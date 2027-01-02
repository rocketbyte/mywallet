/**
 * The tools over a plain list: no database, no model. What the queries return is checked in
 * `queries/__tests__`; here, what the tools do with it.
 *
 *   npx tsx --test packages/backend-apis/src/services/tools/__tests__/tools.test.ts
 */
import assert from 'node:assert/strict';
import { beforeEach, test, type TestContext } from 'node:test';
import { MemoryTransactionQueries, type MemoryRow } from '../../../queries/__tests__/support/memory-transaction-queries';
import { ToolInputError, type Tool, type ToolContext } from '../define-tool';
import { lengthIn, previousPeriod, yearBefore } from '../periods';
import { createTools } from '../registry';

const context: ToolContext = { wallet: { userId: 'me', currency: 'DOP', timezone: 'America/Santo_Domingo' }, canSeeBudget: true };
let counter = 0;
const row = (day: string, merchant: string, pesos: number, more: Partial<MemoryRow> = {}): MemoryRow => ({
  id: String(counter++).padStart(6, '0'), userId: 'me', at: new Date(`${day.length === 10 ? `${day}T12:00` : day}:00-04:00`), isTimeStated: true, merchant, cents: Math.round(pesos * 100),
  currency: 'DOP', category: 'food', direction: 'out', card: null, source: 'email', note: null, isFixed: false, isRecurrent: false, needsReview: false, ...more,
});

const ROWS = [
  row('2026-04-10', 'Uber', 300, { category: 'transport' }),
  row('2026-05-05', 'Uber', 200, { category: 'transport' }),
  row('2026-05-08', 'Gym', 1_000, { category: 'health' }),
  row('2026-05-28', 'Uber', 900, { category: 'transport' }),
  row('2026-06-03T08:15', 'Uber', 500, { category: 'transport' }),
  row('2026-06-03T19:40', 'Café Uno', 150.5, { note: 'con Ana', card: 'purchase' }),
  row('2026-06-10', 'Bravo', 349.5, { category: 'groceries', isTimeStated: false }),
  row('2026-06-10', 'Empresa', 8_000, { direction: 'in', category: 'income' }),
  row('2026-06-11', 'Visa', 5_000, { card: 'payment' }),
  row('2026-06-12', 'Amazon', 20, { currency: 'USD' }),
  row('2026-06-12', 'Stranger', 999_999, { userId: 'someone else' }),
];
const unused = () => Promise.reject(new Error('not used'));
const toolsOver = (rows: MemoryRow[]) =>
  createTools({
    transactions: new MemoryTransactionQueries(rows),
    insights: { getSummary: unused },
    budgets: { getCurrent: unused, spentThisMonth: unused },
    cards: { list: unused },
  });
const named = (name: string, tools = toolsOver(ROWS)): Tool => tools.find((tool) => tool.name === name)!;
const find = (args: Record<string, unknown>): Promise<any> => named('find_transactions').run(context, args);
const analyze = (args: Record<string, unknown>): Promise<any> => named('analyze_transactions').run(context, args);
const JUNE = { startDate: '2026-06-01', endDate: '2026-06-30' };
const clean = (value: unknown) => JSON.parse(JSON.stringify(value));

beforeEach((t) => (t as TestContext).mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-15T15:00:00Z') }));

test('the tools load without a database or an AI library', () => {
  const loaded = Object.keys(require.cache).filter((path) => /node_modules\/(mongoose|mongodb|openai|express)\//.test(path));
  assert.deepEqual(loaded, []);
});

test('every tool only reads, and takes nothing that names a user', () => {
  for (const { name, readOnly, inputSchema } of toolsOver([])) {
    assert.equal(readOnly, true, name);
    assert.deepEqual(Object.keys(inputSchema.properties).filter((field) => /user|tenant|wallet|owner/i.test(field)), []);
  }
});

test('finding: what is shown, its counts and its totals', async () => {
  assert.deepEqual(clean(await find({ startDate: '2026-06-03', endDate: '2026-06-03', sort: 'date' })), {
    basis: { period: '2026-06-03 to 2026-06-03', asOf: '2026-06-15', timezone: 'America/Santo_Domingo', currency: 'DOP', type: 'income and expense' },
    transactionCount: 2,
    totals: { expenses: 650.5 },
    sort: 'date',
    transactions: [
      { date: '2026-06-03', time: '08:15', merchant: 'Uber', amount: 500, category: 'transport', type: 'expense', source: 'email' },
      { date: '2026-06-03', time: '19:40', merchant: 'Café Uno', amount: 150.5, category: 'food', type: 'expense', paidWith: 'card', source: 'email', note: 'con Ana' },
    ],
  });
  const june = await find(JUNE);
  assert.deepEqual([june.transactionCount, june.cardPaymentCount], [5, 1]);
  assert.deepEqual(june.totals, { income: 8_000, expenses: 1_000 });
  assert.deepEqual(june.otherCurrencies, [{ currency: 'USD', expenses: 20 }]);
  assert.equal(june.transactions[0].currency, 'USD');
});

test('finding by position, in and out of range', async () => {
  const second = await find({ ...JUNE, sort: 'date', position: 2 });
  assert.deepEqual([second.position, second.transactions.length, second.transactions[0].merchant, second.leftOut], [2, 1, 'Café Uno', undefined]);
  const missing = await find({ startDate: '2026-06-03', endDate: '2026-06-03', position: 4 });
  assert.deepEqual([missing.transactionCount, missing.transactions], [2, []]);
});

test('an order that rests on an estimated time is said, and only then', async () => {
  const tenth = { startDate: '2026-06-10', endDate: '2026-06-10' };
  assert.equal((await find(tenth)).orderIsExact, false);
  assert.equal('time' in clean(await find({ ...tenth, type: 'expense' })).transactions[0], false);
  assert.equal((await find({ startDate: '2026-06-03', endDate: '2026-06-03' })).orderIsExact, undefined);
});

test('the largest is of one currency, and says what it did not compare', async () => {
  const largest = await find({ ...JUNE, type: 'expense', sort: '-amount', limit: 1 });
  assert.deepEqual([largest.transactions[0].merchant, largest.notComparedCount, largest.leftOut], ['Uber', 1, 2]);
});

test('analyzing: of expenses by default, and a count is of both', async () => {
  const spent = await analyze(JUNE);
  assert.deepEqual([spent.basis.type, spent.total.sum, spent.total.count], ['expense', 1_000, 4]);
  assert.deepEqual(spent.otherCurrencies, [{ currency: 'USD', sum: 20, count: 1 }]);
  const all = await analyze({ ...JUNE, measures: ['count'] });
  assert.deepEqual([all.basis.type, clean(all.total), all.cardPaymentCount], ['income and expense', { count: 5 }, 1]);
});

test('groups: largest first, dates in order, with their share', async () => {
  const byCategory = await analyze({ ...JUNE, groupBy: ['category'], currency: 'DOP' });
  assert.deepEqual(clean(byCategory.groups), [
    { category: 'transport', sum: 500, count: 1, sharePct: 50 },
    { category: 'groceries', sum: 349.5, count: 1, sharePct: 35 },
    { category: 'food', sum: 150.5, count: 1, sharePct: 15.1 },
  ]);
  const byMonth = await analyze({ merchant: 'uber', groupBy: ['month'] });
  assert.deepEqual(byMonth.groups.map((g: any) => [g.month, g.sum]), [['2026-04', 300], ['2026-05', 1_100], ['2026-06', 500]]);
  const byWeekday = await analyze({ ...JUNE, groupBy: ['weekday'] });
  assert.deepEqual(byWeekday.groups.map((g: any) => g.weekday), ['wednesday', 'friday']);
  const topMonth = await analyze({ merchant: 'uber', groupBy: ['month'], order: 'highest', limit: 1 });
  assert.deepEqual(topMonth.groups.map((g: any) => g.month), ['2026-05']);
  const least = await analyze({ ...JUNE, currency: 'DOP', groupBy: ['category'], order: 'lowest', limit: 1 });
  assert.deepEqual(least.groups.map((g: any) => g.category), ['food']);
  const first = await analyze({ ...JUNE, groupBy: ['merchant'], limit: 1 });
  assert.deepEqual([first.groups.length, first.leftOut], [1, 3]);
});

test('comparing: the month so far with the same days of the month before', async () => {
  const result = await analyze({ ...JUNE, compareTo: 'previous_period', groupBy: ['category'], order: 'increase' });
  assert.equal(result.basis.period, '2026-06-01 to 2026-06-15');
  assert.equal(result.comparedWith, '2026-05-01 to 2026-05-15');
  assert.deepEqual(clean(result.total), { sum: 1_000, count: 4, average: 333.33, before: 1_200, change: -200, changePct: -16.7 });
  assert.deepEqual(result.groups.map((g: any) => [g.category, g.before, g.change, g.changePct]), [
    ['groceries', 0, 349.5, null],
    ['transport', 200, 300, 150],
    ['food', 0, 150.5, null],
    ['health', 1_000, -1_000, -100],
  ].sort((a, b) => (b[2] as number) - (a[2] as number)));
});

test('an average for each month counts the part of a month that has passed', async () => {
  const perMonth = await analyze({ startDate: '2026-05-01', averagePer: 'month', currency: 'DOP' });
  // 2,100 in May and 1,000 in June, over a month and a half.
  assert.equal(perMonth.total.averagePerMonth, 2_066.67);
  const perDay = await analyze({ ...JUNE, averagePer: 'day', currency: 'DOP' });
  assert.equal(perDay.total.averagePerDay, 66.67, 'over the 15 days that have passed, not 30');
  const counted = await analyze({ ...JUNE, averagePer: 'day', measures: ['count'] });
  assert.equal(counted.total.averagePerDay, 0.33);
  const always = await analyze({ merchant: 'uber', averagePer: 'day' });
  assert.equal(always.total.averagePerDay, 28.36, '1,900 from the first one, on April 10: 67 days');
});

test('nothing found says so, and gives no figure', async () => {
  for (const result of [await find({ merchant: 'casino' }), await analyze({ merchant: 'casino' })]) {
    assert.equal(result.noData, true);
    assert.deepEqual([result.total, result.totals, result.transactions, result.groups], [undefined, undefined, undefined, undefined]);
  }
  const onlyPayment = await find({ startDate: '2026-06-11', endDate: '2026-06-11' });
  assert.deepEqual([onlyPayment.noData, onlyPayment.cardPaymentCount], [true, 1]);
});

test('what a model writes carelessly is understood when it has one meaning', async () => {
  const careless = await find({ ...JUNE, merchant: '', text: null, categories: 'food', position: '1', isFixed: 'false', currency: 'dop' });
  assert.deepEqual(careless.transactions.map((t: any) => t.merchant), ['Café Uno']);
  assert.equal((await find({ merchant: 'el Bravo', '': {} })).transactionCount, 1);
  assert.equal((await find({ merchant: 'la' })).transactionCount, 0, 'an article alone is the name');
});

test('a call that is wrong is refused with a reason, never answered as another question', async () => {
  const wrong: [Record<string, unknown>, RegExp][] = [
    [{ card: 'Visa' }, /card/],
    [{ userId: 'someone else' }, /userId/],
    [{ constructor: 'x' }, /constructor/],
    [{ startDate: 'mayo' }, /startDate/],
    [{ startDate: '2026-06-10', endDate: '2026-06-01' }, /before/],
    [{ categories: ['casino'] }, /categories/],
    [{ minAmount: 'mucho' }, /minAmount/],
  ];
  const refused = (reason: RegExp) => (error: unknown) => error instanceof ToolInputError && reason.test(error.message);
  for (const [args, reason] of wrong) {
    await assert.rejects(find(args), refused(reason), JSON.stringify(args));
    await assert.rejects(analyze(args), refused(reason), JSON.stringify(args));
  }
  await assert.rejects(find({ position: 0 }), refused(/position/));
  await assert.rejects(analyze({ order: 'increase' }), refused(/compareTo/));
  await assert.rejects(analyze({ compareTo: 'previous_period', groupBy: ['month'] }), refused(/groupBy/));
  await assert.rejects(analyze({ startDate: '2026-07-01', averagePer: 'day' }), refused(/not come yet/));
});

test('a field added to a transaction does not come out of the tool', async () => {
  const leaky = new MemoryTransactionQueries(ROWS);
  const original = leaky.find.bind(leaky);
  leaky.find = async (...args) => {
    const found = await original(...args);
    return { ...found, rows: found.rows.map((r) => ({ ...r, emailText: 'SECRET' })) };
  };
  const tools = createTools({ transactions: leaky, insights: { getSummary: unused }, budgets: { getCurrent: unused, spentThisMonth: unused }, cards: { list: unused } });
  assert.doesNotMatch(JSON.stringify(await named('find_transactions', tools).run(context, JUNE)), /SECRET/);
});

test('a hidden budget stays hidden', async () => {
  const asked: unknown[] = [];
  const tools = createTools({
    transactions: new MemoryTransactionQueries([]),
    insights: { getSummary: (_user, _filters, options) => (asked.push(options), unused()) },
    budgets: { getCurrent: unused, spentThisMonth: unused },
    cards: { list: unused },
  });
  const member = { ...context, canSeeBudget: false };
  await assert.rejects(named('get_budget', tools).run(member, {}), ToolInputError);
  await assert.rejects(named('get_insights', tools).run(member, {}), /not used/);
  assert.deepEqual(asked, [{ budgetHidden: true }]);
});

test('the period before, the year before, and how long a period is', () => {
  const p = (startDate: string, endDate: string) => ({ startDate, endDate });
  assert.deepEqual(previousPeriod(p('2026-03-01', '2026-03-31')), p('2026-02-01', '2026-02-28'));
  assert.deepEqual(previousPeriod(p('2026-03-01', '2026-03-30')), p('2026-02-01', '2026-02-28'));
  assert.deepEqual(previousPeriod(p('2026-01-01', '2026-03-31')), p('2025-10-01', '2025-12-31'));
  assert.deepEqual(previousPeriod(p('2026-01-01', '2026-01-02')), p('2025-12-01', '2025-12-02'));
  assert.deepEqual(previousPeriod(p('2026-06-08', '2026-06-14')), p('2026-06-01', '2026-06-07'));
  assert.deepEqual(yearBefore(p('2024-02-01', '2024-02-29')), p('2023-02-01', '2023-02-28'));
  assert.deepEqual(yearBefore(p('2025-02-01', '2025-02-28')), p('2024-02-01', '2024-02-29'));
  assert.equal(lengthIn('week', p('2026-06-01', '2026-06-14')), 2);
  assert.equal(lengthIn('month', p('2026-02-01', '2026-02-14')), 0.5);
  assert.equal(lengthIn('month', p('2025-12-01', '2026-02-28')), 3);
});
