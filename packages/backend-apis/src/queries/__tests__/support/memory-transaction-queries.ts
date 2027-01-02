/**
 * `TransactionQueries` over a plain list, for tests. It is a second calculation, so it
 * shares no arithmetic, calendar or search code with the real one: cents are whole numbers,
 * and days come from `Intl`.
 */
import {
  assertFilter,
  assertGrouping,
  assertPage,
  type Dimension,
  type FoundTransaction,
  type Grouping,
  type Measures,
  type Page,
  type TransactionFilter,
  type TransactionQueries,
  type Wallet,
} from '../../transaction-queries';

export interface MemoryRow {
  /** Breaks ties, as the identifiers of the database do. */
  id: string;
  userId: string;
  at: Date;
  isTimeStated: boolean;
  merchant: string;
  merchantKey?: string;
  cents: number;
  currency: string;
  category: string;
  direction: 'in' | 'out';
  card: 'purchase' | 'payment' | null;
  source: string;
  note: string | null;
  isFixed: boolean;
  isRecurrent: boolean;
  needsReview: boolean;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** `2026-12-15 14:32` in the timezone. */
function local(at: Date, timeZone: string): string {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' });
    clocks.set(timeZone, clock);
  }
  return clock.format(at);
}

const simple = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const order = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

export class MemoryTransactionQueries implements TransactionQueries {
  constructor(private readonly all: MemoryRow[]) {}

  async find(wallet: Wallet, filter: TransactionFilter, page: Page) {
    assertFilter(filter);
    assertPage(page);
    const byAmount = page.sort === 'amount' || page.sort === '-amount';
    const { rows, cardPayments, notCompared } = this.select(wallet, filter, byAmount);
    const sorted = [...rows].sort(
      (a, b) => (byAmount ? a.cents - b.cents : a.at.getTime() - b.at.getTime()) || order(a.id, b.id),
    );
    if (page.sort.startsWith('-')) sorted.reverse();
    const shown = sorted.slice(page.offset, page.offset + page.limit);
    const dayOf = (row: MemoryRow) => local(row.at, wallet.timezone).slice(0, 10);
    const isDoubtful = (row: MemoryRow) => {
      const sameDay = rows.filter((other) => dayOf(other) === dayOf(row));
      return sameDay.length > 1 && sameDay.some((other) => !other.isTimeStated);
    };
    return {
      rows: shown.map((row) => describe(row, wallet.timezone)),
      total: rows.length,
      cardPayments,
      notCompared,
      isOrderExact: byAmount || !shown.some(isDoubtful),
    };
  }

  async summarize(wallet: Wallet, filter: TransactionFilter, grouping: Grouping) {
    assertFilter(filter);
    assertGrouping(grouping, filter);
    const { rows, cardPayments, notCompared } = this.select(wallet, filter, false);
    const currency = filter.currency ?? wallet.currency;
    const figures = (some: MemoryRow[], of: string): Measures => {
      const cents = some.filter((row) => row.currency === of).map((row) => row.cents);
      if (!filter.type || cents.length === 0) return { count: some.length, sum: null, average: null, min: null, max: null };
      const sum = cents.reduce((a, b) => a + b, 0);
      const sorted = [...cents].sort((a, b) => a - b);
      return {
        count: some.length,
        sum: sum / 100,
        average: Math.round(sum / cents.length) / 100,
        min: sorted[0] / 100,
        max: sorted[sorted.length - 1] / 100,
      };
    };

    const nameOf = (row: MemoryRow, by: Dimension) => {
      const id = groupOf(row, by, wallet.timezone);
      if (by !== 'merchant') return id;
      return rows.filter((other) => groupOf(other, by, wallet.timezone) === id).map((other) => other.merchant).sort(order)[0];
    };
    const names = (some: MemoryRow[]) => grouping.groupBy.map((by) => nameOf(some[0], by));
    const sets = new Map<string, MemoryRow[]>();
    for (const row of rows) {
      const id = names([row]).join('\n');
      sets.set(id, [...(sets.get(id) ?? []), row]);
    }
    const descending = grouping.sort.startsWith('-');
    const field = grouping.sort.replace('-', '') as 'group' | keyof Measures;
    const groups = [...sets.values()]
      .map((some) => ({ names: names(some), ...figures(some, currency) }))
      .filter((group) => group.count >= (grouping.minCount ?? 0))
      .filter((group) => grouping.minTotal === undefined || (group.sum ?? 0) >= grouping.minTotal)
      .sort((a, b) => {
        const byName = order(a.names[0] ?? '', b.names[0] ?? '') || order(a.names[1] ?? '', b.names[1] ?? '');
        if (field === 'group') return descending ? -byName : byName;
        const [x, y] = [a[field], b[field]];
        if (x === y) return byName;
        if (x === null) return 1;
        if (y === null) return -1;
        return descending ? y - x : x - y;
      })
      .map(({ names: [one, two], ...rest }) => ({
        keys: { [grouping.groupBy[0]]: one, ...(grouping.groupBy[1] && { [grouping.groupBy[1]]: two }) },
        ...rest,
      }));
    const isGrouped = grouping.groupBy.length > 0;
    const others = [...new Set(rows.map((row) => row.currency))].filter((other) => other !== currency);
    return {
      currency,
      total: figures(rows, currency),
      groups: isGrouped ? groups.slice(0, grouping.limit) : [],
      groupCount: isGrouped ? groups.length : 0,
      otherCurrencies: others
        .map((other) => ({ currency: other, ...figures(rows.filter((row) => row.currency === other), other) }))
        .sort((a, b) => b.count - a.count || order(a.currency, b.currency)),
      cardPayments,
      notCompared,
    };
  }

  private select(wallet: Wallet, filter: TransactionFilter, byAmount: boolean) {
    const hasLimit = filter.minAmount !== undefined || filter.maxAmount !== undefined;
    const own = this.all.filter((row) => row.userId === wallet.userId && matches(row, filter, wallet.timezone));
    const only = filter.currency ?? (byAmount || hasLimit ? wallet.currency : undefined);
    const inLimits = (row: MemoryRow) =>
      row.cents / 100 >= (filter.minAmount ?? 0) && row.cents / 100 <= (filter.maxAmount ?? Infinity) && (!only || row.currency === only);
    const isAsked = (row: MemoryRow) => (filter.type === 'card_payment' ? row.card === 'payment' : row.card !== 'payment');
    const asked = own.filter(isAsked);
    return {
      rows: asked.filter(inLimits),
      cardPayments: filter.type || filter.paidWith ? null : own.filter((row) => row.card === 'payment' && inLimits(row)).length,
      notCompared: !filter.currency && only ? asked.filter((row) => row.currency !== only).length : 0,
    };
  }
}

/** Everything but the amount, the currency and whether it is a card payment. */
function matches(row: MemoryRow, filter: TransactionFilter, timezone: string): boolean {
  const day = local(row.at, timezone).slice(0, 10);
  const has = (text: string | null, part: string) => text !== null && simple(text).includes(simple(part));
  return (
    (!filter.startDate || day >= filter.startDate) &&
    (!filter.endDate || day <= filter.endDate) &&
    (filter.type !== 'income' || row.direction === 'in') &&
    (filter.type !== 'expense' || row.direction === 'out') &&
    (!filter.categories || filter.categories.includes(row.category)) &&
    (!filter.merchant || has(row.merchant, filter.merchant)) &&
    (!filter.text || has(row.merchant, filter.text) || has(row.note, filter.text)) &&
    (!filter.source || row.source === filter.source) &&
    (!filter.paidWith || (row.card === 'purchase') === (filter.paidWith === 'card')) &&
    (filter.isFixed === undefined || row.isFixed === filter.isFixed) &&
    (filter.isRecurrent === undefined || row.isRecurrent === filter.isRecurrent) &&
    (filter.needsReview === undefined || row.needsReview === filter.needsReview)
  );
}

function groupOf(row: MemoryRow, by: Dimension, timezone: string): string {
  const day = local(row.at, timezone).slice(0, 10);
  const noon = new Date(`${day}T12:00:00Z`);
  const weekday = ((noon.getUTCDay() + 6) % 7) + 1;
  switch (by) {
    case 'day':
      return day;
    case 'month':
      return day.slice(0, 7);
    case 'weekday':
      return String(weekday);
    case 'week':
      noon.setUTCDate(noon.getUTCDate() - weekday + 1);
      return noon.toISOString().slice(0, 10);
    case 'category':
      return row.category;
    case 'merchant':
      return row.merchantKey ?? row.merchant;
    case 'source':
      return row.source;
    case 'paidWith':
      return row.card === 'purchase' ? 'card' : 'other';
  }
}

function describe(row: MemoryRow, timezone: string): FoundTransaction {
  const [day, time] = local(row.at, timezone).split(' ');
  return {
    day,
    time: row.isTimeStated ? time : null,
    merchant: row.merchant,
    amount: row.cents / 100,
    currency: row.currency,
    category: row.category,
    subcategory: null,
    type: row.card === 'payment' ? 'card_payment' : row.direction === 'in' ? 'income' : 'expense',
    paidWith: row.card === 'purchase' ? 'card' : 'other',
    source: row.source,
    note: row.note,
    bank: null,
    accountLastFour: null,
    isFixed: row.isFixed,
    isRecurrent: row.isRecurrent,
    needsReview: row.needsReview,
  };
}
