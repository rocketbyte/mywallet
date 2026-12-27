/**
 * The money rules every total is built from: rounding, what counts as income and
 * expense, and the balance. Queries the database, so it is for activities and
 * services only, never for workflow code.
 */
import { Transaction } from '../models/transaction.model';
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
