import { Transaction } from '../../../temporal-workflows/src/models';
import { NOT_CARD_PAYMENT, countable, round2 } from '../../../temporal-workflows/src/shared/money';
import { dayOf, daysRange, monthRange, type InstantRange } from '../../../temporal-workflows/src/shared/calendar';
import type { WalletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import type { CategorySpendDTO, OtherCurrencyDTO } from '../types/transaction.types';

export interface PeriodFigures {
  income: number;
  expenses: number;
  /** Expenses marked as fixed; the others are variable. */
  fixed: number;
  variable: number;
  count: number;
  /** Highest first and not rounded, so they add up to `expenses`. */
  byCategory: CategorySpendDTO[];
  /** Never converted and never added to the rest. */
  otherCurrencies: OtherCurrencyDTO[];
}

/** What a tenant received and spent in a period; without one, since the beginning. */
export async function periodFigures(wallet: WalletSettings, range?: Partial<InstantRange>): Promise<PeriodFigures> {
  const rows = await Transaction.aggregate<{
    _id: { currency: string; type: 'credit' | 'debit'; category: string | null; isFixed: boolean };
    total: number;
    count: number;
  }>([
    { $match: { userId: wallet.userId, ...NOT_CARD_PAYMENT, ...(range && { transactionDate: range }) } },
    {
      $group: {
        _id: {
          currency: '$currency',
          type: '$transactionType',
          category: '$category',
          isFixed: { $eq: ['$isFixedExpense', true] },
        },
        total: { $sum: '$amount' },
        count: { $sum: 1 },
      },
    },
  ]);

  const own = rows.filter((r) => r._id.currency === wallet.currency);
  const sum = (some: typeof rows) => some.reduce((total, r) => total + r.total, 0);
  const isExpense = (r: (typeof rows)[number]) => r._id.type === 'debit';
  const expenses = own.filter(isExpense);

  const spent = new Map<string, number>();
  for (const { _id, total } of expenses) {
    const category = _id.category ?? 'other';
    spent.set(category, (spent.get(category) ?? 0) + total);
  }

  const currencies = [...new Set(rows.map((r) => r._id.currency))].filter((c) => c !== wallet.currency);
  return {
    income: round2(sum(own.filter((r) => !isExpense(r)))),
    expenses: round2(sum(expenses)),
    fixed: round2(sum(expenses.filter((r) => r._id.isFixed))),
    variable: round2(sum(expenses.filter((r) => !r._id.isFixed))),
    count: own.reduce((total, r) => total + r.count, 0),
    byCategory: [...spent]
      .map(([category, total]) => ({ category, spent: total }))
      .sort((a, b) => b.spent - a.spent || a.category.localeCompare(b.category)),
    otherCurrencies: currencies.sort().map((currency) => {
      const some = rows.filter((r) => r._id.currency === currency);
      return {
        currency,
        income: round2(sum(some.filter((r) => !isExpense(r)))),
        expenses: round2(sum(some.filter(isExpense))),
        count: some.reduce((total, r) => total + r.count, 0),
      };
    }),
  };
}

export interface DailyExpense {
  day: string;
  category: string;
  isFixed: boolean;
  spent: number;
}

/** Expenses per day, category and kind. */
export async function dailyExpenses(wallet: WalletSettings, first: string, last: string): Promise<DailyExpense[]> {
  const rows = await Transaction.aggregate<{ _id: Omit<DailyExpense, 'spent'>; spent: number }>([
    {
      $match: {
        ...countable(wallet),
        transactionType: 'debit',
        transactionDate: daysRange(first, last, wallet.timezone),
      },
    },
    {
      $group: {
        _id: {
          day: { $dateToString: { format: '%Y-%m-%d', date: '$transactionDate', timezone: wallet.timezone } },
          category: '$category',
          isFixed: { $eq: ['$isFixedExpense', true] },
        },
        spent: { $sum: '$amount' },
      },
    },
  ]);
  return rows.map(({ _id, spent }) => ({ ..._id, spent }));
}

export interface FixedCharge {
  merchant: string;
  category: string;
  amount: number;
  /** The last day it was posted. */
  lastDay: string;
  isPosted: boolean;
}

/**
 * The fixed expenses of a month: last month's and this month's, each once. The same
 * category, amount and merchant in both months is one commitment.
 */
export async function fixedCharges(wallet: WalletSettings, year: number, month: number): Promise<FixedCharge[]> {
  const current = monthRange(year, month, wallet.timezone);
  const previous = month === 1 ? monthRange(year - 1, 12, wallet.timezone) : monthRange(year, month - 1, wallet.timezone);
  const rows = await Transaction.aggregate<{
    _id: { merchant: string; category: string; amount: number };
    last: Date;
  }>([
    {
      $match: {
        ...countable(wallet),
        transactionType: 'debit',
        isFixedExpense: true,
        transactionDate: { $gte: previous.$gte, $lt: current.$lt },
      },
    },
    {
      $group: {
        _id: { merchant: '$merchant', category: '$category', amount: '$amount' },
        last: { $max: '$transactionDate' },
      },
    },
  ]);
  return rows.map(({ _id, last }) => ({
    ..._id,
    lastDay: dayOf(last, wallet.timezone),
    isPosted: last >= current.$gte,
  }));
}
