/**
 * The figures of the assistant's queries, each worked out twice: by the database and by a
 * plain list. A new database has to pass this file unchanged, but for `connect`.
 *
 *   npx tsx --test packages/backend-apis/src/queries/__tests__/transaction-queries.test.ts
 *
 * It runs on a temporary database, or on a new one in the server of TEST_MONGODB_URI.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { container } from 'tsyringe';
import { Transaction } from '../../../../temporal-workflows/src/models';
import { registerQueries } from '../register';
import {
  DIMENSIONS,
  InvalidQueryError,
  QueryTooLargeError,
  TRANSACTION_QUERIES,
  type Dimension,
  type Grouping,
  type Page,
  type TransactionFilter,
  type TransactionQueries,
  type Wallet,
} from '../transaction-queries';
import { MemoryTransactionQueries, type MemoryRow } from './support/memory-transaction-queries';

const WALLETS = 300;
const QUESTIONS_PER_WALLET = 12;
const PAGE: Page = { sort: 'date', offset: 0, limit: 50 };
const TOTAL: Grouping = { groupBy: [], sort: 'group', limit: 20 };

let server: MongoMemoryServer | undefined;
let queries: TransactionQueries;

before(async () => {
  const given = process.env.TEST_MONGODB_URI;
  if (!given) server = await MongoMemoryServer.create();
  // Always a database of its own, so that dropping it can never touch another.
  await mongoose.connect(given ?? server!.getUri(), { dbName: `queries_test_${Date.now()}_${process.pid}` });
  await Transaction.init();
  const scope = container.createChildContainer();
  registerQueries(scope);
  queries = scope.resolve<TransactionQueries>(TRANSACTION_QUERIES);
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await server?.stop();
});

/** The same numbers in every run, so that a failure can be repeated. */
function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  return { int, chance: (p: number) => next() < p, pick: <T>(items: readonly T[]): T => items[int(items.length)] };
}
type Random = ReturnType<typeof randomFrom>;

// Some change their clock, two of them at midnight, and one is half an hour off.
const TIMEZONES = ['America/Santo_Domingo', 'America/New_York', 'Europe/Madrid', 'America/Havana', 'America/Santiago', 'Asia/Kolkata', 'Pacific/Auckland', 'UTC'];
const MERCHANTS: [string, string?][] = [
  ['Uber', 'uber'], ['Uber *trip', 'uber'], ['Uber Eats', 'uber eats'], ['Café Santo Domingo'], ['CAFE del Mar'], ['Bravo (Centro)'], ['7-Eleven'], ['Ñoño & Cía.'], ['A.B'], ['Axb'],
];
const SEARCHES = ['uber', 'cafe', 'CAFÉ', 'ñono', 'nono', 'a.b', '(centro)', '7-e', 'café  santo', '&', '.*', 'nothing like it'];
const CATEGORIES = ['food', 'groceries', 'transport', 'other'];
const CURRENCIES = ['DOP', 'USD', 'EUR'];
const SOURCES = ['email', 'manual', 'chat'];
const HOUR = 3_600_000;
const START = Date.UTC(2025, 9, 1);

function randomRows(random: Random, { userId, currency }: Wallet): MemoryRow[] {
  const from = START + random.int(300) * 24 * HOUR;
  const days = random.pick([2, 20, 400]);
  const rows: MemoryRow[] = [];
  for (let i = random.int(60); i > 0; i--) {
    const [merchant, merchantKey] = random.pick(MERCHANTS);
    const at = rows.length > 0 && random.chance(0.15) ? random.pick(rows).at : new Date(from + random.int(days * 48) * (HOUR / 2));
    const card = random.pick(['purchase', 'payment', null, null, null] as const);
    rows.push({
      id: String(new mongoose.Types.ObjectId()),
      userId, at, merchant, card,
      ...(random.chance(0.7) && merchantKey && { merchantKey }),
      isTimeStated: random.chance(0.7),
      cents: random.pick([random.int(1_000), random.int(10_000_000), 201, 100]),
      currency: random.chance(0.8) ? currency : random.pick(CURRENCIES),
      category: random.pick(CATEGORIES),
      direction: random.chance(0.2) ? 'in' : 'out',
      source: random.pick(SOURCES),
      note: random.chance(0.3) ? random.pick(['regalo de mamá', 'uber al trabajo', '100%']) : null,
      isFixed: random.chance(0.2), isRecurrent: random.chance(0.2), needsReview: random.chance(0.2),
    });
  }
  return rows;
}

const store = (rows: MemoryRow[], random: Random) =>
  Transaction.collection.insertMany(
    rows.map((row) => ({
      _id: new mongoose.Types.ObjectId(row.id),
      userId: row.userId,
      emailId: row.id,
      transactionDate: row.at,
      merchant: row.merchant,
      amount: row.cents / 100,
      currency: row.currency,
      category: row.category,
      transactionType: row.direction === 'in' ? 'credit' : 'debit',
      source: row.source,
      rawEmailText: 'PRIVATE',
      ...(row.merchantKey && { merchantKey: row.merchantKey }),
      // Rows from before a field have none.
      ...(row.isTimeStated ? { timeSource: 'stated' } : random.chance(0.5) && { timeSource: random.pick(['day', 'email', 'email_day']) }),
      ...(row.card ? { cardRole: row.card } : random.chance(0.3) && { cardRole: null }),
      ...(row.note !== null && { note: row.note }),
      ...((row.isFixed || random.chance(0.5)) && { isFixedExpense: row.isFixed }),
      ...((row.isRecurrent || random.chance(0.5)) && { isRecurrent: row.isRecurrent }),
      ...(row.needsReview && { needsReview: true }),
    })),
  );

function randomFilter(random: Random, rows: MemoryRow[]): TransactionFilter {
  const filter: TransactionFilter = {};
  const day = () => (rows.length > 0 ? random.pick(rows).at : new Date(START)).toISOString().slice(0, 10);
  if (random.chance(0.6)) [filter.startDate, filter.endDate] = [day(), day()].sort();
  else if (random.chance(0.2)) filter.startDate = day();
  if (random.chance(0.6)) filter.type = random.pick(['income', 'expense', 'expense', 'card_payment'] as const);
  if (random.chance(0.2)) filter.categories = random.chance(0.5) ? [random.pick(CATEGORIES)] : ['food', 'other'];
  if (random.chance(0.2)) filter.merchant = random.pick(SEARCHES);
  if (random.chance(0.1)) filter.text = random.pick([...SEARCHES, 'mama', '100%']);
  if (random.chance(0.2)) filter.minAmount = random.pick([0, 1, 2.01, 500]);
  if (random.chance(0.1)) filter.maxAmount = random.pick([500, 2_500.5, 90_000]);
  if (random.chance(0.15)) filter.currency = random.pick(CURRENCIES);
  if (random.chance(0.1)) filter.source = random.pick(SOURCES);
  if (random.chance(0.1) && filter.type !== 'card_payment') filter.paidWith = random.pick(['card', 'other'] as const);
  if (random.chance(0.1)) filter.isFixed = random.chance(0.5);
  if (random.chance(0.1)) filter.isRecurrent = random.chance(0.5);
  if (random.chance(0.1)) filter.needsReview = random.chance(0.5);
  return filter;
}

function randomGrouping(random: Random, { type }: TransactionFilter): Grouping {
  const first = random.pick(DIMENSIONS);
  const second = random.pick(DIMENSIONS);
  const groupBy: Dimension[] = random.chance(0.1) ? [] : random.chance(0.4) && second !== first ? [first, second] : [first];
  const sort = type ? random.pick(['sum', '-sum', 'average', '-min', 'max', 'count', '-group'] as const) : random.pick(['count', '-count', 'group'] as const);
  return {
    groupBy, sort,
    limit: random.pick([1, 5, 50]),
    ...(random.chance(0.2) && { minCount: 2 }),
    ...(random.chance(0.2) && type && { minTotal: 100 }),
  };
}

test(`${WALLETS} random wallets: the database and a plain list give the same answers`, async () => {
  const random = randomFrom(20_270_102);
  const wallets = Array.from({ length: WALLETS }, (_, i): Wallet => ({
    userId: `wallet-${i}`,
    currency: random.pick(CURRENCIES),
    timezone: random.pick(TIMEZONES),
  }));
  const rowsOf = new Map(wallets.map((wallet) => [wallet, randomRows(random, wallet)]));
  const all = [...rowsOf.values()].flat();
  await store(all, random);
  const memory = new MemoryTransactionQueries(all);

  let withRows = 0;
  let withGroups = 0;
  for (const [wallet, rows] of rowsOf) {
    const questions = Array.from({ length: QUESTIONS_PER_WALLET }, () => {
      const filter = randomFilter(random, rows);
      const page: Page = {
        sort: random.pick(['date', '-date', 'amount', '-amount'] as const),
        offset: random.pick([0, 0, 1, 3]),
        limit: random.pick([1, 10, 50]),
      };
      return { filter, page, grouping: randomGrouping(random, filter) };
    });
    await Promise.all(
      questions.map(async ({ filter, page, grouping }) => {
        const [found, expected] = await Promise.all([queries.find(wallet, filter, page), memory.find(wallet, filter, page)]);
        assert.deepEqual(found, expected, `find ${JSON.stringify({ wallet, filter, page })}`);
        const [summary, second] = await Promise.all([queries.summarize(wallet, filter, grouping), memory.summarize(wallet, filter, grouping)]);
        assert.deepEqual(summary, second, `summarize ${JSON.stringify({ wallet, filter, grouping })}`);
        withRows += found.rows.length > 0 ? 1 : 0;
        withGroups += summary.groups.length > 1 ? 1 : 0;
      }),
    );
  }
  // Equal because both are empty would prove nothing.
  assert.ok(withRows > 1_000, `only ${withRows} questions found something`);
  assert.ok(withGroups > 500, `only ${withGroups} questions had several groups`);
});

/** Transactions of one wallet, written out, with the answer known in advance. */
async function walletWith(userId: string, rows: Record<string, unknown>[]): Promise<Wallet> {
  await Transaction.collection.insertMany(
    rows.map((row, i) => ({
      userId, emailId: `${userId}-${i}`, merchant: `Shop ${i + 1}`, amount: 100, currency: 'DOP', category: 'food', transactionType: 'debit', timeSource: 'stated', ...row,
    })),
  );
  return { userId, currency: 'DOP', timezone: 'America/Santo_Domingo' };
}
const at = (time: string) => new Date(`2026-12-15T${time}:00-04:00`);
const DEC_15 = { startDate: '2026-12-15', endDate: '2026-12-15' };

test('the 4th transaction of a day, in the timezone of the wallet, without card payments', async () => {
  const wallet = await walletWith('fourth', [
    { transactionDate: new Date('2026-12-14T23:59:00-04:00'), merchant: 'Day before' },
    { transactionDate: at('23:30'), merchant: 'Fifth' },
    { transactionDate: at('00:00'), merchant: 'First' },
    { transactionDate: at('10:00'), merchant: 'Payment', cardRole: 'payment' },
    { transactionDate: at('09:00'), merchant: 'Second' },
    { transactionDate: at('12:00'), merchant: 'Third' },
    { transactionDate: at('18:45'), merchant: 'Fourth' },
    { transactionDate: new Date('2026-12-16T00:00:00-04:00'), merchant: 'Day after' },
  ]);
  const { rows, total, cardPayments, isOrderExact } = await queries.find(wallet, DEC_15, { sort: 'date', offset: 3, limit: 1 });
  assert.deepEqual(rows.map(({ merchant, time }) => [merchant, time]), [['Fourth', '18:45']]);
  assert.deepEqual({ total, cardPayments, isOrderExact }, { total: 5, cardPayments: 1, isOrderExact: true });

  const sixth = await queries.find(wallet, DEC_15, { sort: 'date', offset: 5, limit: 1 });
  assert.deepEqual([sixth.rows, sixth.total], [[], 5]);
});

test('an order that rests on an estimated time says so, and shows no time', async () => {
  const wallet = await walletWith('estimated', [
    { transactionDate: at('09:00') },
    { transactionDate: at('12:00'), timeSource: 'day' },
    { transactionDate: new Date('2026-12-16T12:00:00-04:00'), timeSource: 'day' },
  ]);
  const day = await queries.find(wallet, DEC_15, PAGE);
  assert.equal(day.isOrderExact, false);
  assert.deepEqual(day.rows.map(({ time }) => time), ['09:00', null]);
  // Alone in its day, it has no order to be wrong about.
  assert.equal((await queries.find(wallet, { startDate: '2026-12-16' }, PAGE)).isOrderExact, true);
});

test('amounts in different currencies are never compared', async () => {
  const wallet = await walletWith('currencies', [
    { transactionDate: at('09:00'), amount: 5_000 },
    { transactionDate: at('10:00'), amount: 9_000, currency: 'JPY' },
  ]);
  const largest = await queries.find(wallet, { type: 'expense' }, { sort: '-amount', offset: 0, limit: 1 });
  assert.deepEqual([largest.rows[0].amount, largest.rows[0].currency, largest.notCompared], [5_000, 'DOP', 1]);
  const { total, otherCurrencies } = await queries.summarize(wallet, { type: 'expense' }, TOTAL);
  assert.deepEqual([total.count, total.sum, otherCurrencies[0].currency, otherCurrencies[0].sum], [2, 5_000, 'JPY', 9_000]);
});

test('a merchant written in several ways is listed once, with one name', async () => {
  const wallet = await walletWith('merchants', [
    { transactionDate: at('09:00'), merchant: 'Uber *trip', merchantKey: 'uber' },
    { transactionDate: new Date('2026-11-15T09:00:00-04:00'), merchant: 'Uber', merchantKey: 'uber' },
    // Stored before the key existed.
    { transactionDate: at('10:00'), merchant: 'Uber' },
    { transactionDate: at('11:00'), merchant: 'Uber Eats', merchantKey: 'uber eats' },
  ]);
  const { groups } = await queries.summarize(wallet, { type: 'expense' }, { groupBy: ['merchant', 'month'], sort: 'group', limit: 10 });
  assert.deepEqual(groups.map(({ keys, sum }) => [keys.merchant, keys.month, sum]), [
    ['Uber', '2026-11', 100],
    ['Uber', '2026-12', 200],
    ['Uber Eats', '2026-12', 100],
  ]);
});

test('income and expenses are counted together but never added', async () => {
  const wallet = await walletWith('mixed', [
    { transactionDate: at('09:00') },
    { transactionDate: at('10:00'), transactionType: 'credit' },
  ]);
  assert.deepEqual((await queries.summarize(wallet, {}, TOTAL)).total, { count: 2, sum: null, average: null, min: null, max: null });
});

test('an average keeps its cent', async () => {
  const wallet = await walletWith('cents', [
    { transactionDate: at('09:00'), amount: 1 },
    { transactionDate: at('10:00'), amount: 1.01 },
  ]);
  assert.equal((await queries.summarize(wallet, { type: 'expense' }, TOTAL)).total.average, 1.01);
});

test('nothing private comes out, and of an account only its last four digits', async () => {
  const wallet = await walletWith('private', [
    { transactionDate: at('09:00'), rawEmailText: 'SECRET', emailSubject: 'SECRET', emailFrom: 'SECRET', workflowId: 'SECRET', extractedData: { a: 'SECRET' }, futureField: 'SECRET', accountNumber: '9601-2345-6789', bankName: 'Popular' },
    { transactionDate: at('10:00'), accountNumber: 'Ana 12' },
  ]);
  const { rows } = await queries.find(wallet, {}, PAGE);
  assert.doesNotMatch(JSON.stringify(rows), /SECRET|9601|2345|Ana 12|private/);
  assert.deepEqual(rows.map(({ bank, accountLastFour }) => [bank, accountLastFour]), [['Popular', '6789'], [null, null]]);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'accountLastFour', 'amount', 'bank', 'category', 'currency', 'day', 'isFixed', 'isRecurrent', 'merchant', 'needsReview', 'note', 'paidWith', 'source', 'subcategory', 'time', 'type',
  ]);
});

test('a question that makes no sense is refused with a reason', async () => {
  const wallet = await walletWith('refused', [{ transactionDate: at('09:00') }]);
  const filters: [TransactionFilter, RegExp][] = [
    [{ startDate: '2026-02-30' }, /not a day/],
    [{ startDate: 'yesterday' }, /not a day/],
    [{ startDate: '2026-12-16', endDate: '2026-12-15' }, /before/],
    [{ minAmount: 10, maxAmount: 5 }, /below/],
    [{ minAmount: Number.NaN }, /0 or more/],
    [{ merchant: '  ' }, /empty/],
    [{ categories: [] }, /empty/],
    [{ type: 'card_payment', paidWith: 'card' }, /paidWith/],
  ];
  const refused = (reason: RegExp) => (error: unknown) => error instanceof InvalidQueryError && reason.test(error.message);
  for (const [filter, reason] of filters) {
    await assert.rejects(queries.find(wallet, filter, PAGE), refused(reason), JSON.stringify(filter));
    await assert.rejects(queries.summarize(wallet, filter, TOTAL), refused(reason), JSON.stringify(filter));
  }
  await assert.rejects(queries.find(wallet, {}, { ...PAGE, limit: 51 }), refused(/limit/));
  await assert.rejects(queries.find(wallet, {}, { ...PAGE, offset: -1 }), refused(/position/));
  await assert.rejects(queries.summarize(wallet, {}, { ...TOTAL, sort: '-sum' }), refused(/type/));
  await assert.rejects(queries.summarize(wallet, {}, { ...TOTAL, groupBy: ['day', 'day'] }), refused(/two different/));
  await assert.rejects(queries.summarize(wallet, {}, { ...TOTAL, groupBy: ['day', 'week', 'month'] }), refused(/at most two/));
});

test('too many groups is an error, never part of the answer', async () => {
  const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i, 16));
  const wallet = await walletWith('large', Array.from({ length: 1_001 }, (_, i) => ({ transactionDate: day(i) })));
  await assert.rejects(queries.summarize(wallet, {}, { ...TOTAL, groupBy: ['day'] }), QueryTooLargeError);
  const byMonth = await queries.summarize(wallet, {}, { ...TOTAL, groupBy: ['month'] });
  assert.equal(byMonth.total.count, 1_001);
});

test('every query uses an index and reads no row of another wallet', async () => {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ transactionDate: new Date(Date.UTC(2026, 0, 1 + (i % 300))) }));
  const small = await walletWith('small', rows(30));
  await walletWith('huge', rows(20_000));
  const db = mongoose.connection.db!;
  await db.command({ profile: 2 });
  await queries.find(small, { type: 'expense', merchant: 'shop' }, PAGE);
  await queries.find(small, { startDate: '2026-01-05', text: 'shop' }, { ...PAGE, sort: '-amount' });
  await queries.summarize(small, { type: 'expense', categories: ['food'] }, { ...TOTAL, groupBy: ['month', 'merchant'] });
  await queries.summarize(small, { minAmount: 5 }, { ...TOTAL, groupBy: ['week'] });
  await db.command({ profile: 0 });
  const plans = await db.collection('system.profile').find({ ns: /\.transactions$/, planSummary: { $exists: true } }).toArray();
  assert.ok(plans.length >= 10, `the profiler saw ${plans.length} queries`);
  for (const { planSummary, docsExamined } of plans) {
    assert.doesNotMatch(planSummary, /COLLSCAN/);
    assert.ok((docsExamined ?? 0) <= 30, `${planSummary} read ${docsExamined} rows`);
  }
});
