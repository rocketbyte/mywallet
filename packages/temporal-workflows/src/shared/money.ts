/**
 * The money rules every total is built from: rounding, what counts as income and
 * expense, and the balance. Queries the database, so it is for activities and
 * services only, never for workflow code.
 */
import { Transaction, type CardRole } from '../models/transaction.model';
import { bankChargeKind } from './bank-charge';
import { addDays, monthRange, startOfDay, type Day, type InstantRange } from './calendar';
import type { WalletSettings } from './wallet-settings';

/**
 * Leaves out card payments. They settle a debt whose purchases already counted,
 * so every income or expense total must match on this.
 */
export const NOT_CARD_PAYMENT = { cardRole: { $ne: 'payment' } } as const;

/** The transactions a total may add: the tenant's, in its currency, without card payments. */
export function countable(wallet: WalletSettings) {
  return { userId: wallet.userId, currency: wallet.currency, ...NOT_CARD_PAYMENT };
}

export type BalanceBasis = 'income' | 'budget';

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Income (credits) and expenses (debits) of one calendar month (`month` 1-12). */
export async function monthTotals(
  wallet: WalletSettings,
  year: number,
  month: number,
): Promise<{ income: number; expenses: number }> {
  return rangeTotals(wallet, monthRange(year, month, wallet.timezone));
}

export function rangeTotals(
  wallet: WalletSettings,
  transactionDate: InstantRange,
): Promise<{ income: number; expenses: number }> {
  return incomeAndExpenses({ ...countable(wallet), transactionDate });
}

/** Expenses by category, largest first. */
export async function categoryTotals(
  wallet: WalletSettings,
  transactionDate: InstantRange,
): Promise<{ category: string; total: number; count: number }[]> {
  const rows = await Transaction.aggregate<{ _id: string | null; total: number; count: number }>([
    { $match: { ...countable(wallet), transactionType: 'debit', transactionDate } },
    { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $sort: { total: -1, _id: 1 } },
  ]);
  return rows.map(({ _id, total, count }) => ({ category: _id ?? 'other', total: round2(total), count }));
}

export interface MonthTotals {
  income: number;
  /** Always `withoutCards.total + onCards.total`. */
  expenses: number;
  withoutCards: { total: number; count: number };
  /** `bankCharges` is what the banks charged themselves, already inside `total`. */
  onCards: { total: number; count: number; bankCharges: number };
  /** They settle purchases that already counted, so they are in none of the others. */
  cardPayments: { total: number; count: number };
  /** Of everything but card payments. */
  count: number;
}

/**
 * What each month had in each currency, by month (`YYYY-MM`) and currency; one without
 * transactions is not in it. An expense is on a card by its role, which survives
 * deleting the card, so an old month never changes. `bankCharges` is only told for
 * `detailed`, because it needs the merchants of that month.
 */
export async function totalsByMonth(
  { userId, timezone }: WalletSettings,
  transactionDate: InstantRange,
  detailed: string,
): Promise<Map<string, Map<string, MonthTotals>>> {
  const month = { $dateToString: { format: '%Y-%m', date: '$transactionDate', timezone } };
  const isPurchase = { $and: [{ $eq: ['$cardRole', 'purchase'] }, { $eq: ['$transactionType', 'debit'] }] };
  const rows = await Transaction.aggregate<{
    _id: { month: string; currency: string; type: 'credit' | 'debit'; role: CardRole | null; merchant: string | null };
    total: number;
    count: number;
  }>([
    { $match: { userId, transactionDate } },
    {
      $group: {
        _id: {
          month,
          currency: '$currency',
          type: '$transactionType',
          role: { $ifNull: ['$cardRole', null] },
          merchant: { $cond: [{ $and: [{ $eq: [month, detailed] }, isPurchase] }, '$merchant', null] },
        },
        total: { $sum: '$amount' },
        count: { $sum: 1 },
      },
    },
  ]);

  const groups = new Map<string, Map<string, typeof rows>>();
  for (const row of rows) {
    const byCurrency = groups.get(row._id.month) ?? new Map<string, typeof rows>();
    byCurrency.set(row._id.currency, [...(byCurrency.get(row._id.currency) ?? []), row]);
    groups.set(row._id.month, byCurrency);
  }
  return new Map(
    [...groups].map(([key, byCurrency]) => [key, new Map([...byCurrency].map(([currency, some]) => [currency, addUp(some)]))]),
  );

  function addUp(some: typeof rows): MonthTotals {
    const sum = (of: typeof rows) => ({
      total: round2(of.reduce((total, r) => total + r.total, 0)),
      count: of.reduce((count, r) => count + r.count, 0),
    });
    const counted = some.filter((r) => r._id.role !== 'payment');
    const debits = counted.filter((r) => r._id.type === 'debit');
    const purchases = debits.filter((r) => r._id.role === 'purchase');
    const [expenses, onCards] = [sum(debits), sum(purchases)];
    return {
      income: sum(counted.filter((r) => r._id.type === 'credit')).total,
      expenses: expenses.total,
      // What is left, so that rounding never makes the parts differ from the whole.
      withoutCards: { total: round2(expenses.total - onCards.total), count: expenses.count - onCards.count },
      onCards: { ...onCards, bankCharges: sum(purchases.filter((r) => bankChargeKind(r._id.merchant ?? ''))).total },
      cardPayments: sum(some.filter((r) => r._id.role === 'payment')),
      count: sum(counted).count,
    };
  }
}

/** Everything recorded, or recorded up to the end of a day: income minus expenses. */
export async function lifetimeBalance(wallet: WalletSettings, last?: Day): Promise<number> {
  const until = last && { transactionDate: { $lt: startOfDay(addDays(last, 1), wallet.timezone) } };
  const { income, expenses } = await incomeAndExpenses({ ...countable(wallet), ...until });
  return round2(income - expenses);
}

async function incomeAndExpenses(match: Record<string, unknown>): Promise<{ income: number; expenses: number }> {
  const rows = await Transaction.aggregate<{ _id: 'credit' | 'debit'; total: number }>([
    { $match: match },
    { $group: { _id: '$transactionType', total: { $sum: '$amount' } } },
  ]);
  const total = (type: 'credit' | 'debit') => round2(rows.find((r) => r._id === type)?.total ?? 0);
  return { income: total('credit'), expenses: total('debit') };
}

/** What is left this month: the higher of income and budget, minus the costs. */
export function budgetBalance(
  income: number,
  totalBudget: number,
  expenses: number,
): { balance: number; balanceBasis: BalanceBasis } {
  const balanceBasis = income > totalBudget ? 'income' : 'budget';
  return { balance: round2(Math.max(income, totalBudget) - expenses), balanceBasis };
}
