/**
 * What can be asked about a wallet's transactions, in the words of the business. It
 * knows no database, so that one can replace another: each implementation must give the
 * same figures in `__tests__/transaction-queries.test.ts`.
 *
 * Rules every implementation keeps, so that no caller can forget them:
 * - Only the wallet's own transactions, in days of its timezone.
 * - A card payment settles a debt: it is in no count, order or total unless it is asked
 *   for by its type. `cardPayments` says how many were left out.
 * - Amounts in different currencies are never added or compared. An order or a limit by
 *   amount is in one currency, the wallet's own by default.
 */
import { addDays, type Day } from '../../../temporal-workflows/src/shared/calendar';

/** The name it is registered under. */
export const TRANSACTION_QUERIES = 'TransactionQueries';

export interface Wallet {
  userId: string;
  currency: string;
  timezone: string;
}

export type TransactionKind = 'income' | 'expense' | 'card_payment';

/** All of them must hold. */
export interface TransactionFilter {
  /** Both days included. */
  startDate?: Day;
  endDate?: Day;
  /** Without it: income and expenses. */
  type?: TransactionKind;
  categories?: string[];
  /** Part of the merchant's name, whatever its case and accents. */
  merchant?: string;
  /** The same, in the merchant's name or the note. */
  text?: string;
  minAmount?: number;
  maxAmount?: number;
  currency?: string;
  source?: string;
  paidWith?: 'card' | 'other';
  isFixed?: boolean;
  isRecurrent?: boolean;
  needsReview?: boolean;
}

export type TransactionOrder = 'date' | '-date' | 'amount' | '-amount';

export interface Page {
  sort: TransactionOrder;
  offset: number;
  limit: number;
}

/** Everything a transaction may show. Identifiers, emails and accounts are not in it. */
export interface FoundTransaction {
  day: Day;
  /** `HH:mm`. Null when neither the bank nor the user stated it. */
  time: string | null;
  merchant: string;
  amount: number;
  currency: string;
  category: string;
  subcategory: string | null;
  type: TransactionKind;
  paidWith: 'card' | 'other';
  source: string;
  note: string | null;
  bank: string | null;
  accountLastFour: string | null;
  isFixed: boolean;
  isRecurrent: boolean;
  needsReview: boolean;
}

interface Scope {
  /** Card payments that match but were left out. Null when the filter rules them in or out. */
  cardPayments: number | null;
  /** Matches in another currency, which an order or a limit by amount cannot compare. */
  notCompared: number;
}

export interface FoundTransactions extends Scope {
  rows: FoundTransaction[];
  /** Every match, not only the rows of this page. */
  total: number;
  /** False when a row shares its day with another and one of them has no stated time. */
  isOrderExact: boolean;
}

export const DIMENSIONS = ['day', 'week', 'month', 'weekday', 'category', 'merchant', 'source', 'paidWith'] as const;
/** `week` is its Monday, and `weekday` is 1 for Monday to 7 for Sunday. */
export type Dimension = (typeof DIMENSIONS)[number];

/**
 * `count` covers every currency. The rest is in the currency of the figures only, and
 * null without transactions in it, or without a `type`: income and expenses do not add up.
 */
export interface Measures {
  count: number;
  sum: number | null;
  average: number | null;
  min: number | null;
  max: number | null;
}

export type Measure = keyof Measures;

export interface Grouping {
  groupBy: Dimension[];
  /** By a measure, or by the groups themselves. */
  sort: Measure | `-${Measure}` | 'group' | '-group';
  limit: number;
  minCount?: number;
  minTotal?: number;
}

export interface TransactionGroup extends Measures {
  keys: Partial<Record<Dimension, string>>;
}

export interface TransactionSummary extends Scope {
  /** The currency of the figures. */
  currency: string;
  /** Of every match, also of those in no group shown. */
  total: Measures;
  groups: TransactionGroup[];
  /** Groups that passed `minCount` and `minTotal`, shown or not. */
  groupCount: number;
  /** Each with figures in its own currency. */
  otherCurrencies: (Measures & { currency: string })[];
}

export interface TransactionQueries {
  find(wallet: Wallet, filter: TransactionFilter, page: Page): Promise<FoundTransactions>;
  summarize(wallet: Wallet, filter: TransactionFilter, grouping: Grouping): Promise<TransactionSummary>;
}

/** The question cannot be asked like that. The message says how to correct it. */
export class InvalidQueryError extends Error {}

/** The answer would be too large or too slow. Nothing partial is ever returned. */
export class QueryTooLargeError extends Error {
  constructor() {
    super('That covers too much. Ask for a shorter period or fewer groups');
  }
}

export const MAX_ROWS = 50;
/** Groups worked out for one question, in all its currencies. */
export const MAX_GROUPS = 1_000;

const isDay = (day: Day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && addDays(day, 0) === day;

export function assertFilter(filter: TransactionFilter): void {
  const { startDate, endDate, minAmount, maxAmount } = filter;
  for (const day of [startDate, endDate]) {
    if (day !== undefined && !isDay(day)) throw new InvalidQueryError(`${day} is not a day. Use YYYY-MM-DD`);
  }
  if (startDate && endDate && startDate > endDate) throw new InvalidQueryError('endDate must not be before startDate');
  for (const amount of [minAmount, maxAmount]) {
    if (amount !== undefined && !(Number.isFinite(amount) && amount >= 0)) throw new InvalidQueryError('An amount must be 0 or more');
  }
  if (minAmount !== undefined && maxAmount !== undefined && minAmount > maxAmount) {
    throw new InvalidQueryError('maxAmount must not be below minAmount');
  }
  if (filter.merchant?.trim() === '' || filter.text?.trim() === '') throw new InvalidQueryError('The text to look for is empty');
  if (filter.categories?.length === 0) throw new InvalidQueryError('categories is empty. Leave it out for all of them');
  if (filter.type === 'card_payment' && filter.paidWith) throw new InvalidQueryError('paidWith is not for card payments');
}

const isWhole = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

export function assertPage({ offset, limit }: Page): void {
  if (!isWhole(limit, 1, MAX_ROWS)) throw new InvalidQueryError(`limit must be from 1 to ${MAX_ROWS}`);
  if (!isWhole(offset, 0, 1_000_000)) throw new InvalidQueryError('The position is out of range');
}

export function assertGrouping({ groupBy, limit, sort, minTotal }: Grouping, filter: TransactionFilter): void {
  if (groupBy.length > 2 || new Set(groupBy).size !== groupBy.length) {
    throw new InvalidQueryError('groupBy takes at most two different values');
  }
  if (!isWhole(limit, 1, MAX_GROUPS)) throw new InvalidQueryError(`limit must be from 1 to ${MAX_GROUPS}`);
  const needsAmounts = minTotal !== undefined || !['count', 'group'].includes(sort.replace('-', ''));
  if (needsAmounts && !filter.type) throw new InvalidQueryError('Set type to compare amounts: income and expenses do not add up');
}
