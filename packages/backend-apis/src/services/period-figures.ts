import { Transaction } from '../../../temporal-workflows/src/models';
import { NOT_CARD_PAYMENT, countable, round2 } from '../../../temporal-workflows/src/shared/money';
import { dayOf, daysRange, monthRange, type InstantRange } from '../../../temporal-workflows/src/shared/calendar';
import { paidFixedCharges, type Charge } from '../../../temporal-workflows/src/shared/insights';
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

export interface FixedCharge extends Charge {
  /** The last day it was posted. */
  lastDay: string;
  isPosted: boolean;
}

/**
 * The fixed expenses of a month: this month's, and last month's still to come. One that
 * this month's bank email did not mark as fixed is here too, with `isFixed` false.
 */
export async function fixedCharges(wallet: WalletSettings, year: number, month: number): Promise<FixedCharge[]> {
  const current = monthRange(year, month, wallet.timezone);
  const previous = month === 1 ? monthRange(year - 1, 12, wallet.timezone) : monthRange(year, month - 1, wallet.timezone);
  const rows = await Transaction.find({
    ...countable(wallet),
    transactionType: 'debit',
    $or: [{ transactionDate: current }, { transactionDate: previous, isFixedExpense: true }],
  })
    .select('merchant category amount isFixedExpense transactionDate')
    .sort({ transactionDate: 1, _id: 1 })
    .lean();
  const charges = rows.map(({ merchant, category, amount, isFixedExpense, transactionDate }): FixedCharge => ({
    merchant,
    category: category ?? 'other',
    amount,
    isFixed: isFixedExpense === true,
    lastDay: dayOf(transactionDate, wallet.timezone),
    isPosted: transactionDate >= current.$gte,
  }));

  const posted = charges.filter((c) => c.isPosted);
  const before = charges.filter((c) => !c.isPosted);
  const paid = paidFixedCharges(before, posted);
  const payments = new Set(paid.values());
  return [...before.filter((c) => !paid.has(c)), ...posted.filter((c) => c.isFixed || payments.has(c))];
}
