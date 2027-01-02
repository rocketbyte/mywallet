/**
 * `TransactionQueries` on MongoDB: the only file of the assistant's tools that knows the
 * database. Production runs 4.4, so nothing newer, such as `$dateTrunc`, is used.
 */
import { mongo, type PipelineStage } from 'mongoose';
import { Transaction } from '../../../temporal-workflows/src/models';
import { addDays, dayOf, daysRange, startOfDay, timeOf } from '../../../temporal-workflows/src/shared/calendar';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import {
  MAX_GROUPS,
  QueryTooLargeError,
  assertFilter,
  assertGrouping,
  assertPage,
  type Dimension,
  type FoundTransaction,
  type FoundTransactions,
  type Grouping,
  type Measures,
  type Page,
  type TransactionFilter,
  type TransactionGroup,
  type TransactionOrder,
  type TransactionQueries,
  type TransactionSummary,
  type Wallet,
} from './transaction-queries';

type Match = Record<string, unknown>;

const TIMEOUT_MS = 5_000;
const MAX_TIME_EXPIRED = 50;

/** `_id` breaks ties, so a position always means the same transaction. */
const SORTS: Record<TransactionOrder, Record<string, 1 | -1>> = {
  date: { transactionDate: 1, _id: 1 },
  '-date': { transactionDate: -1, _id: -1 },
  amount: { amount: 1, _id: 1 },
  '-amount': { amount: -1, _id: -1 },
};

/** The only fields read. Anything else, such as the text of an email, stays in the database. */
const FIELDS = {
  _id: 0, transactionDate: 1, timeSource: 1, merchant: 1, amount: 1, currency: 1, category: 1, subcategory: 1, transactionType: 1,
  cardRole: 1, source: 1, note: 1, bankName: 1, accountNumber: 1, isFixedExpense: 1, isRecurrent: 1, needsReview: 1,
} as const;

interface StoredRow {
  transactionDate: Date;
  /** Absent in rows older than the field, whose time cannot be trusted. */
  timeSource?: string;
  merchant: string;
  amount: number;
  currency: string;
  category?: string | null;
  subcategory?: string | null;
  transactionType: 'credit' | 'debit';
  cardRole?: 'purchase' | 'payment' | null;
  source?: string | null;
  note?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  isFixedExpense?: boolean;
  isRecurrent?: boolean;
  needsReview?: boolean;
}

interface StoredGroup {
  _id: { first?: string | number | null; second?: string | number | null; currency: string };
  merchant: string;
  count: number;
  sum: number;
  min: number;
  max: number;
}

export class MongoTransactionQueries implements TransactionQueries {
  async find(wallet: Wallet, filter: TransactionFilter, page: Page): Promise<FoundTransactions> {
    assertFilter(filter);
    assertPage(page);
    const isByAmount = page.sort.endsWith('amount');
    const { match, scope } = plan(wallet, filter, isByAmount);
    const [rows, total, left] = await inTime(
      Promise.all([
        Transaction.aggregate<StoredRow>([
          { $match: match },
          { $sort: SORTS[page.sort] },
          { $skip: page.offset },
          { $limit: page.limit },
          { $project: FIELDS },
        ]).option({ maxTimeMS: TIMEOUT_MS }),
        count(match),
        scope(),
      ]),
    );
    const found = rows.map((row) => toFound(row, wallet.timezone));
    return { rows: found, total, ...left, isOrderExact: isByAmount || (await inTime(isOrderExact(wallet, match, found))) };
  }

  async summarize(wallet: Wallet, filter: TransactionFilter, grouping: Grouping): Promise<TransactionSummary> {
    assertFilter(filter);
    assertGrouping(grouping, filter);
    const currency = filter.currency ?? wallet.currency;
    const { match, scope } = plan(wallet, filter, false);
    const [first, second] = grouping.groupBy;
    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $group: {
          _id: {
            ...(first && { first: keyOf(first, wallet.timezone) }),
            ...(second && { second: keyOf(second, wallet.timezone) }),
            currency: '$currency',
          },
          merchant: { $min: '$merchant' },
          count: { $sum: 1 },
          sum: { $sum: '$amount' },
          min: { $min: '$amount' },
          max: { $max: '$amount' },
        },
      },
      { $limit: MAX_GROUPS + 1 },
    ];
    const [stored, left] = await inTime(
      Promise.all([Transaction.aggregate<StoredGroup>(pipeline).option({ maxTimeMS: TIMEOUT_MS }), scope()]),
    );
    if (stored.length > MAX_GROUPS) throw new QueryTooLargeError();

    const hasAmounts = filter.type !== undefined;
    const keysOf = keysIn(stored, grouping.groupBy);
    const groups = [...groupedBy(stored, (part) => JSON.stringify(keysOf(part)))]
      .map(([, parts]): TransactionGroup => ({ keys: keysOf(parts[0]), ...measure(parts, currency, hasAmounts) }))
      .filter((group) => group.count >= (grouping.minCount ?? 0) && (grouping.minTotal === undefined || (group.sum ?? 0) >= grouping.minTotal))
      .sort(orderOf(grouping));
    const byCurrency = groupedBy(stored.filter(({ _id }) => _id.currency !== currency), ({ _id }) => _id.currency);
    return {
      currency,
      total: measure(stored, currency, hasAmounts),
      groups: first ? groups.slice(0, grouping.limit) : [],
      groupCount: first ? groups.length : 0,
      otherCurrencies: [...byCurrency]
        .map(([other, parts]) => ({ currency: other, ...measure(parts, other, hasAmounts) }))
        .sort((a, b) => b.count - a.count || compare(a.currency, b.currency)),
      ...left,
    };
  }
}

/** The match of a question, and how to count what its rules leave out. */
function plan(wallet: Wallet, filter: TransactionFilter, isByAmount: boolean) {
  const comparesAmounts = isByAmount || filter.minAmount !== undefined || filter.maxAmount !== undefined;
  const isOneCurrency = comparesAmounts && filter.currency === undefined;
  const match = matchOf(wallet, isOneCurrency ? { ...filter, currency: wallet.currency } : filter);
  return {
    match,
    scope: async () => {
      const { minAmount: _min, maxAmount: _max, ...anyAmount } = filter;
      const isSplit = filter.type !== undefined || filter.paidWith !== undefined;
      const [cardPayments, notCompared] = await Promise.all([
        isSplit ? null : count({ ...match, cardRole: 'payment' }),
        isOneCurrency ? count({ ...matchOf(wallet, anyAmount), currency: { $ne: wallet.currency } }) : 0,
      ]);
      return { cardPayments, notCompared };
    },
  };
}

function matchOf({ userId, timezone }: Wallet, filter: TransactionFilter): Match {
  const { startDate, endDate, type, minAmount, maxAmount, paidWith } = filter;
  const text = filter.text && containing(filter.text);
  return {
    userId,
    cardRole:
      type === 'card_payment' ? 'payment' : paidWith === 'card' ? 'purchase' : paidWith === 'other' ? null : { $ne: 'payment' },
    ...((startDate || endDate) && {
      transactionDate: {
        ...(startDate && { $gte: startOfDay(startDate, timezone) }),
        ...(endDate && { $lt: startOfDay(addDays(endDate, 1), timezone) }),
      },
    }),
    ...(type === 'income' && { transactionType: 'credit' }),
    ...(type === 'expense' && { transactionType: 'debit' }),
    ...(filter.categories && { category: { $in: filter.categories } }),
    ...((minAmount !== undefined || maxAmount !== undefined) && {
      amount: { ...(minAmount !== undefined && { $gte: minAmount }), ...(maxAmount !== undefined && { $lte: maxAmount }) },
    }),
    ...(filter.currency && { currency: filter.currency }),
    ...(filter.source && { source: filter.source }),
    ...(filter.isFixed !== undefined && { isFixedExpense: flag(filter.isFixed) }),
    ...(filter.isRecurrent !== undefined && { isRecurrent: flag(filter.isRecurrent) }),
    ...(filter.needsReview !== undefined && { needsReview: flag(filter.needsReview) }),
    ...(filter.merchant && { merchant: containing(filter.merchant) }),
    ...(text && { $or: [{ merchant: text }, { note: text }] }),
  };
}

/** Rows stored before a flag existed have no field, which means false. */
const flag = (value: boolean) => (value ? true : { $ne: true });

/** The accents themselves, because the database does not read `\u`. */
const MARKS = '[\u0300-\u036f]*';
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Every letter by the one it is without accents: `a` has `a á à ä ã…`, in both cases. */
const LETTERS = new Map<string, string>();
for (let code = 0x41; code <= 0x17f; code++) {
  const letter = String.fromCharCode(code);
  const base = plain(letter).toLowerCase();
  if (/^[a-z]$/.test(base)) LETTERS.set(base, (LETTERS.get(base) ?? '') + letter);
}

/** `cafe` finds `Café`, and the other way round. What the user writes is never a pattern. */
function containing(text: string) {
  const pattern = [...plain(text.trim()).toLowerCase()]
    .map((char) => {
      const letters = LETTERS.get(char);
      if (letters) return `[${letters}]${MARKS}`;
      return /\s/.test(char) ? '\\s+' : char.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
    })
    .join('')
    .replace(/(?:\\s\+)+/g, '\\s+');
  return { $regex: pattern, $options: 'i' };
}

function keyOf(dimension: Dimension, timezone: string): unknown {
  const date = (format: string) => ({ $dateToString: { format, date: '$transactionDate', timezone } });
  switch (dimension) {
    case 'day':
      return date('%Y-%m-%d');
    case 'week':
      return date('%G-%V');
    case 'month':
      return date('%Y-%m');
    case 'weekday':
      return date('%u');
    case 'category':
      return { $ifNull: ['$category', 'other'] };
    case 'merchant':
      return { $ifNull: ['$merchantKey', '$merchant'] };
    case 'source':
      return { $ifNull: ['$source', 'email'] };
    case 'paidWith':
      return { $cond: [{ $eq: ['$cardRole', 'purchase'] }, 'card', 'other'] };
  }
}

/**
 * How to name a group. A merchant has one name in the whole answer, however many ways it
 * is written. Two that end with the same name are one group: rows without a key are
 * grouped by name, and nobody should read the same merchant twice.
 */
function keysIn(stored: StoredGroup[], groupBy: Dimension[]): (part: StoredGroup) => TransactionGroup['keys'] {
  const keyAt = ({ _id }: StoredGroup, i: number) => String(i === 0 ? _id.first : _id.second);
  const merchantAt = groupBy.indexOf('merchant');
  const names = new Map<string, string>();
  for (const part of merchantAt === -1 ? [] : stored) {
    const key = keyAt(part, merchantAt);
    const name = names.get(key);
    if (name === undefined || part.merchant < name) names.set(key, part.merchant);
  }
  return (part) =>
    Object.fromEntries(
      groupBy.map((dimension, i) => {
        const key = keyAt(part, i);
        return [dimension, dimension === 'week' ? mondayOf(key) : dimension === 'merchant' ? names.get(key) : key];
      }),
    );
}

/** The Monday of an ISO week such as `2026-53`. January 4 is always in the first one. */
function mondayOf(isoWeek: string): string {
  const [year, week] = isoWeek.split('-').map(Number);
  const fourth = `${String(year).padStart(4, '0')}-01-04`;
  const weekday = new Date(`${fourth}T00:00:00Z`).getUTCDay() || 7;
  return addDays(fourth, (week - 1) * 7 + 1 - weekday);
}

function measure(parts: StoredGroup[], currency: string, hasAmounts: boolean): Measures {
  const all = parts.reduce((sum, part) => sum + part.count, 0);
  const own = parts.filter(({ _id }) => _id.currency === currency);
  if (!hasAmounts || own.length === 0) return { count: all, sum: null, average: null, min: null, max: null };
  const sum = round2(own.reduce((total, part) => total + part.sum, 0));
  const ownCount = own.reduce((total, part) => total + part.count, 0);
  return {
    count: all,
    sum,
    // In cents: 2.01 ÷ 2 is 1.00499… as a fraction, and would lose its cent.
    average: Math.round(Math.round(sum * 100) / ownCount) / 100,
    min: round2(Math.min(...own.map((part) => part.min))),
    max: round2(Math.max(...own.map((part) => part.max))),
  };
}

/** Groups with equal measures are in the order of their names. */
function orderOf({ sort, groupBy }: Grouping) {
  const direction = sort.startsWith('-') ? -1 : 1;
  const by = sort.replace('-', '') as 'group' | keyof Measures;
  const names = (a: TransactionGroup, b: TransactionGroup) =>
    groupBy.reduce((order, dimension) => order || compare(a.keys[dimension] ?? '', b.keys[dimension] ?? ''), 0);
  return (a: TransactionGroup, b: TransactionGroup) => {
    if (by === 'group') return direction * names(a, b);
    const [x, y] = [a[by], b[by]];
    // Without amounts in the currency there is nothing to compare: last, in both directions.
    if (x === null || y === null) return Number(x === null) - Number(y === null) || names(a, b);
    return direction * (x - y) || names(a, b);
  };
}

/** Whether the order within each day shown rests only on stated times. */
async function isOrderExact({ timezone }: Wallet, match: Match, rows: FoundTransaction[]): Promise<boolean> {
  if (rows.length === 0) return true;
  const days = rows.map(({ day }) => day).sort(compare);
  const shown = new Set(days);
  const perDay = await Transaction.aggregate<{ _id: string; count: number; stated: number }>([
    { $match: { $and: [match, { transactionDate: daysRange(days[0], days[days.length - 1], timezone) }] } },
    {
      $group: {
        _id: keyOf('day', timezone),
        count: { $sum: 1 },
        stated: { $sum: { $cond: [{ $eq: ['$timeSource', 'stated'] }, 1, 0] } },
      },
    },
  ]).option({ maxTimeMS: TIMEOUT_MS });
  return perDay.every(({ _id, count: inDay, stated }) => !shown.has(_id) || inDay === 1 || stated === inDay);
}

function toFound(row: StoredRow, timezone: string): FoundTransaction {
  const digits = row.accountNumber?.replace(/\D/g, '') ?? '';
  return {
    day: dayOf(row.transactionDate, timezone),
    time: row.timeSource === 'stated' ? timeOf(row.transactionDate, timezone) : null,
    merchant: row.merchant,
    amount: round2(row.amount),
    currency: row.currency,
    category: row.category ?? 'other',
    subcategory: row.subcategory || null,
    type: row.cardRole === 'payment' ? 'card_payment' : row.transactionType === 'credit' ? 'income' : 'expense',
    paidWith: row.cardRole === 'purchase' ? 'card' : 'other',
    source: row.source ?? 'email',
    note: row.note || null,
    bank: row.bankName || null,
    accountLastFour: digits.length >= 4 ? digits.slice(-4) : null,
    isFixed: row.isFixedExpense === true,
    isRecurrent: row.isRecurrent === true,
    needsReview: row.needsReview === true,
  };
}

function count(match: Match): Promise<number> {
  return Transaction.countDocuments(match).maxTimeMS(TIMEOUT_MS).exec();
}

async function inTime<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof mongo.MongoServerError && error.code === MAX_TIME_EXPIRED) throw new QueryTooLargeError();
    throw error;
  }
}

/** By code unit, as the database orders text, so that the server's language changes nothing. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupedBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
