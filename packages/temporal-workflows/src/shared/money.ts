/**
 * The money rules every total is built from: rounding, month ranges,
 * income/expense totals and the balance. Queries the database, so it is for
 * activities and services only, never for workflow code.
 */
import { Transaction } from '../models/transaction.model';

/**
 * Leaves out card payments. They settle a debt whose purchases already counted,
 * so every income or expense total must match on this.
 */
export const NOT_CARD_PAYMENT = { cardRole: { $ne: 'payment' } } as const;

export type BalanceBasis = 'income' | 'budget';

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The whole calendar month (`month` 1-12) in server local time, both ends inclusive. */
export function monthRange(year: number, month: number): { $gte: Date; $lte: Date } {
  return {
    $gte: new Date(year, month - 1, 1),
    $lte: new Date(year, month, 0, 23, 59, 59, 999),
  };
}

/** Income (credits) and expenses (debits) of one calendar month, card payments left out. */
export async function monthTotals(
  userId: string,
  year: number,
  month: number,
): Promise<{ income: number; expenses: number }> {
  const rows = await Transaction.aggregate<{ _id: 'credit' | 'debit'; total: number }>([
    { $match: { userId, ...NOT_CARD_PAYMENT, transactionDate: monthRange(year, month) } },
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
