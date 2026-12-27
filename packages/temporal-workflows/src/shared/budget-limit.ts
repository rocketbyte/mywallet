import { Budget, BudgetInterface } from '../models/budget.model';
import { Transaction } from '../models/transaction.model';
import { dayOf, monthOf, monthRange } from './calendar';
import { countable, monthTotals, round2 } from './money';
import type { WalletSettings } from './wallet-settings';

/**
 * Resolves the **effective** budget row for `(userId, year, month)` using the
 * carry-forward rule shared across the system:
 *   1. the exact row for that month, else
 *   2. the most recent row at or before that month (limits carried forward), else
 *   3. null (the user has never set any budget).
 *
 * This is the single source of truth for "which budget applies to month M";
 * both the read-time budget API and the store-time alert evaluation use it so
 * their notion of the effective limit can never diverge.
 */
export async function resolveEffectiveBudget(
  userId: string,
  year: number,
  month: number,
): Promise<BudgetInterface | null> {
  const exact = await Budget.findOne({ userId, year, month }).lean<BudgetInterface>();
  if (exact) return exact;

  const prior = await Budget.findOne({
    userId,
    $or: [{ year: { $lt: year } }, { year, month: { $lte: month } }],
  })
    .sort({ year: -1, month: -1 })
    .lean<BudgetInterface>();
  return prior ?? null;
}

/**
 * The effective budget limit for a single category in `(year, month)`, or `null`
 * when the category is not budgeted (or the user has no budget at all). A limit
 * of `0` is returned as `0` — callers decide whether a zero limit is actionable.
 */
export async function resolveCategoryLimit(
  userId: string,
  category: string,
  year: number,
  month: number,
): Promise<number | null> {
  const budget = await resolveEffectiveBudget(userId, year, month);
  if (!budget) return null;
  const entry = (budget.categories ?? []).find((c) => c.category === category);
  if (!entry) return null;
  return entry.budgetAmount ?? 0;
}

/**
 * Month-to-date **debit** total for a category in the calendar month containing
 * `date`, in the tenant's timezone and currency. Matches the aggregation the budget API uses to
 * compute live `spent`, so store-time evaluation sees the same figure the user
 * sees. Includes any transaction already persisted for that month.
 */
export async function monthToDateCategorySpend(
  wallet: WalletSettings,
  category: string,
  date: Date,
): Promise<number> {
  const { year, month } = monthOf(dayOf(date, wallet.timezone));
  const rows = await Transaction.aggregate<{ _id: null; total: number }>([
    {
      $match: {
        ...countable(wallet),
        category,
        transactionType: 'debit',
        transactionDate: monthRange(year, month, wallet.timezone),
      },
    },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return round2(rows[0]?.total ?? 0);
}

/** The budget cap of a stored row; rows without one add up their categories. */
export function budgetTotal(budget: Pick<BudgetInterface, 'totalBudget' | 'categories'>): number {
  return round2(
    budget.totalBudget ??
      (budget.categories ?? []).reduce((sum, c) => sum + (c.budgetAmount ?? 0), 0),
  );
}

/**
 * The month's budget as the budget screen shows it: the effective (possibly
 * carried-forward) cap against spending computed from the transactions.
 */
export async function monthBudgetFigures(
  wallet: WalletSettings,
  year: number,
  month: number,
): Promise<{ totalBudget: number; totalSpent: number; percentUsed: number } | null> {
  const budget = await resolveEffectiveBudget(wallet.userId, year, month);
  if (!budget) return null;
  const totalBudget = budgetTotal(budget);
  const { expenses } = await monthTotals(wallet, year, month);
  return {
    totalBudget,
    totalSpent: expenses,
    percentUsed: totalBudget > 0 ? round2((expenses / totalBudget) * 100) : 0,
  };
}
