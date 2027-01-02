/**
 * Answers written by code, over the real tools and a plain list of transactions.
 *
 *   npx tsx --test packages/backend-apis/src/services/chat/__tests__/answer.test.ts
 */
import assert from 'node:assert/strict';
import { beforeEach, test, type TestContext } from 'node:test';
import { figuresIn } from '../../../../../temporal-workflows/src/shared/figures';
import { MemoryTransactionQueries, type MemoryRow } from '../../../queries/__tests__/support/memory-transaction-queries';
import { createTools } from '../../tools/registry';
import { ABOUT, writeAnswer, type AnswerContext } from '../answer';
import { languageOf, type Language } from '../language';
import { money, periodPhrase, plain } from '../phrases';

const TODAY = '2026-06-15';
let id = 0;
const row = (day: string, merchant: string, pesos: number, more: Partial<MemoryRow> = {}): MemoryRow => ({
  id: String(id++).padStart(6, '0'), userId: 'me', at: new Date(`${day.length === 10 ? `${day}T12:00` : day}:00-04:00`), isTimeStated: true, merchant,
  cents: Math.round(pesos * 100), currency: 'DOP', category: 'food', direction: 'out', card: null, source: 'email', note: null, isFixed: false, isRecurrent: false, needsReview: false, ...more,
});
const ROWS = [
  row('2026-05-05', 'Uber', 200, { category: 'transport' }),
  row('2026-05-08', 'Gym', 1_000, { category: 'health' }),
  row('2026-06-03T08:15', 'Uber', 500, { category: 'transport' }),
  row('2026-06-03T19:40', 'UBER *EATS*', 150.5, { note: 'con\n- Ana', card: 'purchase' }),
  row('2026-06-10', 'Bravo', 1_349.5, { category: 'groceries', isTimeStated: false }),
  row('2026-06-10', 'Empresa', 8_000, { direction: 'in', category: 'income' }),
  row('2026-06-11', 'Visa', 5_000, { card: 'payment' }),
  row('2026-06-12', 'Amazon', 20, { currency: 'USD' }),
];
const unused = () => Promise.reject(new Error('not used'));
const TOOLS = createTools({
  transactions: new MemoryTransactionQueries(ROWS),
  insights: { getSummary: unused },
  budgets: { getCurrent: unused, spentThisMonth: unused },
  cards: { list: unused },
});
const context = (language: Language, about?: string): AnswerContext => ({ language, today: TODAY, currency: 'DOP', about });
async function ask(tool: string, args: Record<string, unknown>, language: Language = 'en') {
  const wallet = { userId: 'me', currency: 'DOP', timezone: 'America/Santo_Domingo' };
  const result = await TOOLS.find(({ name }) => name === tool)!.run({ wallet, canSeeBudget: true }, args);
  return { result, text: writeAnswer(tool, result, context(language))! };
}
const find = async (args: Record<string, unknown>, language?: Language) => (await ask('find_transactions', args, language)).text;
const analyze = async (args: Record<string, unknown>, language?: Language) => (await ask('analyze_transactions', args, language)).text;
const JUNE = { startDate: '2026-06-01', endDate: '2026-06-30' };

beforeEach((t) => (t as TestContext).mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-15T15:00:00Z') }));

test('a total says its days, its filters and how many', async () => {
  assert.equal(
    await analyze({ ...JUNE, categories: ['transport'] }),
    'So far in June 2026 you spent **RD$500.00** in 1 expense (Transport).',
  );
  assert.equal(
    await analyze({ ...JUNE, categories: ['transport'] }, 'es'),
    'En lo que va de junio de 2026 gastaste **RD$500.00** en 1 gasto (Transporte).',
  );
  assert.match(await analyze(JUNE), /\*\*RD\$2,000\.00\*\*.*Of those, in other currencies and not added: US\$20\.00\./);
  assert.match(await analyze({ startDate: '2026-06-12', endDate: '2026-06-12' }), /^On June 12, 2026: 1 expense, none in DOP\. Of those.*US\$20\.00\.$/);
});

test('a count keeps card payments apart', async () => {
  assert.equal(await analyze({ ...JUNE, measures: ['count'] }), 'So far in June 2026 you had **5 transactions**. Apart from that, 1 card payment.');
  assert.equal(await analyze({ ...JUNE, measures: ['count'] }, 'es'), 'En lo que va de junio de 2026 tuviste **5 transacciones**. Aparte, 1 pago de tarjeta.');
});

test('a position, and one that does not exist', async () => {
  const day = { startDate: '2026-06-03', endDate: '2026-06-03', sort: 'date' };
  assert.equal(
    await find({ ...day, position: 2 }, 'es'),
    'Número 2 de 2 transacciones el 3 de junio de 2026, desde la primera:\n**UBER EATS** · RD$150.50 · 3 jun 2026, 19:40 · Comida y restaurantes · con - Ana',
  );
  assert.equal(await find({ ...day, position: 4 }), 'There are only 2 transactions on June 3, 2026.');
});

test('an order that rests on an estimated time is said', async () => {
  const tenth = { startDate: '2026-06-10', endDate: '2026-06-10', sort: 'date', position: 1 };
  assert.match(await find(tenth), /approximate/);
  assert.match(await find(tenth, 'es'), /aproximado/);
  assert.doesNotMatch(await find({ startDate: '2026-06-03', endDate: '2026-06-03' }), /approximate/);
});

test('a list: its totals, each row, and the largest', async () => {
  const text = await find({ ...JUNE, limit: 2 });
  assert.match(text, /^So far in June 2026: 5 transactions; spent \*\*RD\$2,000\.00\*\*, received \*\*RD\$8,000\.00\*\*\./);
  assert.match(text, /The latest:\n- \*\*Amazon\*\* · US\$20\.00 · Jun 12, 2026/);
  assert.match(await find({ ...JUNE, type: 'expense', sort: '-amount', limit: 1 }), /^The largest of 3 expenses so far in June 2026:\n\*\*Bravo\*\* · RD\$1,349\.50/);
});

test('groups: each with its figure, and the highest of the dates', async () => {
  assert.equal(
    await analyze({ merchant: 'uber', groupBy: ['month'] }),
    'In everything recorded you spent **RD$850.50** in 3 expenses (uber). Average RD$283.50.\n- **May 2026**: RD$200.00, 1 expense, 23.5%\n- **June 2026**: RD$650.50, 2 expenses, 76.5%\nThe highest: June 2026.',
  );
  assert.match(await analyze({ merchant: 'uber', groupBy: ['month'], order: 'highest', limit: 1 }, 'es'), /^En primer lugar: \*\*Junio de 2026\*\*, RD\$650\.50/);
  assert.match(await analyze({ ...JUNE, groupBy: ['weekday'] }, 'es'), /- \*\*Miércoles\*\*: RD\$2,000\.00, 3 gastos, 100%\n- \*\*Viernes\*\*: en otra moneda, 1 gasto\n/);
  assert.match(await analyze({ ...JUNE, groupBy: ['merchant'], order: 'highest', limit: 2 }), /And 2 more\.$/);
});

test('a comparison says both periods and which way it went', async () => {
  const text = await analyze({ ...JUNE, compareTo: 'previous_period', groupBy: ['category'], order: 'decrease' });
  assert.match(text, /From May 1, 2026 to May 15, 2026: RD\$1,200\.00\. Now it is \*\*RD\$800\.00 more\*\* \(66\.7%\)\./);
  assert.match(text, /\n- \*\*Health\*\*: RD\$0\.00, 0 expenses, 0%, before RD\$1,000\.00, RD\$1,000\.00 less\n/);
  assert.match(await analyze({ ...JUNE, categories: ['transport'], compareTo: 'previous_period' }, 'es'), /Ahora es \*\*RD\$300\.00 más\*\* \(150%\)/);
});

test('nothing found has no figures', async () => {
  for (const text of [await find({ merchant: 'casino' }), await analyze({ merchant: 'casino' })]) {
    assert.match(text, /^There are no (transactions|expenses) in everything recorded \(casino\)\.$/);
  }
});

const ARGS: Record<string, unknown>[] = [
  {}, JUNE, { type: 'income' }, { type: 'card_payment' }, { currency: 'USD' }, { minAmount: 100, maxAmount: 900 }, { text: 'ana' }, { paidWith: 'card' }, { isFixed: false }, { needsReview: true },
  { startDate: TODAY, endDate: TODAY }, { startDate: '2026-06-10' }, { endDate: '2026-05-31' }, { startDate: '2026-01-01', endDate: '2026-12-31' },
];
const FIND = [{}, { sort: 'amount' }, { sort: '-amount', position: 2 }, { limit: 1 }, { limit: 3, sort: 'date' }];
const ANALYZE: Record<string, unknown>[] = [
  {}, { measures: ['count'] }, { measures: ['average'] }, { measures: ['min', 'max'] }, { measures: ['max'], groupBy: ['category'] }, { averagePer: 'day' }, { averagePer: 'month', measures: ['count'] },
  { groupBy: ['week', 'category'] }, { groupBy: ['source', 'paidWith'] }, { groupBy: ['day'] }, { compareTo: 'previous_period' }, { compareTo: 'previous_year', groupBy: ['merchant'] },
  { compareTo: 'previous_period', measures: ['count'], groupBy: ['category'], order: 'increase', limit: 1 }, { groupBy: ['merchant'], minCount: 2 },
];

test('every figure of every answer is in the result, in both languages', async () => {
  let checked = 0;
  for (const args of ARGS) {
    for (const [tool, more] of [...FIND.map((m) => ['find_transactions', m] as const), ...ANALYZE.map((m) => ['analyze_transactions', m] as const)]) {
      for (const language of ['en', 'es'] as const) {
        const { result, text } = await ask(tool, { ...args, ...more }, language).catch((error: Error) => {
          // Two of the combinations have no answer, and say so.
          assert.match(error.message, /not come yet|compareTo/);
          return { result: {}, text: '' };
        });
        const known = new Set(JSON.stringify(result).match(/\d+(?:\.\d+)?/g)?.map(Number));
        for (const { kind, values } of figuresIn(text)) {
          if (kind !== 'money' && kind !== 'percent') continue;
          assert.ok(values.some((value) => known.has(value)), `${values.join('/')} in: ${text}`);
          checked += 1;
        }
        assert.doesNotMatch(text, /undefined|null|NaN|\[object| {2}/, text);
      }
    }
  }
  assert.ok(checked > 1_000, String(checked));
});

const INSIGHTS = {
  period: '2026-06-01 to 2026-06-15', income: 80_000, expenses: 43_900, net: 36_100, savingsRatePct: 45.1,
  before: { period: '2026-05-01 to 2026-05-15', expenses: 33_400, expensesChangePct: 31.4 },
  categories: [{ category: 'housing', spent: 25_000, before: 25_000 }, { category: 'food', spent: 4_000, before: 1_200, isUnusual: true }],
  budget: { limit: 60_000, usedPct: 73.2 }, forecast: { spentByMonthEnd: 55_860.33, safeToSpendPerDay: 2_256.25 },
  monthlyPayments: [{ merchant: 'Netflix', amount: 800 }], upcoming: [{ label: 'Visa', amount: 20_000, dueDate: '2026-06-25' }, { label: 'Gym', amount: 900, dueDate: null }],
};

test('the insights answer what was asked about', () => {
  const about = (topic?: string, language: Language = 'en', result: object = INSIGHTS) => writeAnswer('get_insights', result, context(language, topic))!;
  assert.match(about('savings', 'es'), /^Has ahorrado \*\*RD\$36,100\.00\*\*, el 45\.1% de tus ingresos\./);
  assert.match(about('forecast'), /RD\$55,860\.33/);
  assert.equal(about('daily_limit', 'es'), 'Puedes gastar unos **RD$2,256.25 al día** hasta el final del mes.');
  assert.match(about('payments'), /Netflix\*\*: RD\$800\.00[\s\S]+Visa\*\*: RD\$20,000\.00, June 25, 2026[\s\S]+usual day has passed/);
  assert.match(about('unusual'), /Food & Dining\*\*: RD\$4,000\.00, before RD\$1,200\.00$/);
  assert.match(about(), /spent \*\*RD\$43,900\.00\*\*[\s\S]+now 31\.4% more[\s\S]+73\.2% of your budget of RD\$60,000\.00/);
  assert.equal(about('made up'), about(), 'an unknown subject gets the summary');
  const past = { period: '2026-01-01 to 2026-01-31', income: 100, expenses: 300, net: -200 };
  assert.match(about('forecast', 'en', past), /only work that out for the current month/);
  assert.match(about('savings', 'en', past), /^You spent \*\*RD\$200\.00\*\* more than you received\./);
  assert.equal(about(undefined, 'es', { period: past.period, noData: true }), 'No hay transacciones en enero de 2026.');
  for (const topic of ABOUT) for (const language of ['en', 'es'] as const) assert.doesNotMatch(about(topic, language), /undefined|null|NaN/);
});

test('the budget and the cards', () => {
  const budget = (result: object, language: Language = 'en') => writeAnswer('get_budget', result, context(language))!;
  assert.match(budget({ monthlyLimit: 1_000, spentThisMonth: 400, remaining: 600, balanceBasis: 'budget' }), /RD\$400\.00.*RD\$1,000\.00.*left \*\*RD\$600\.00\*\*\.$/);
  assert.match(budget({ monthlyLimit: 1_000, spentThisMonth: 1_400, remaining: -400, balanceBasis: 'budget' }, 'es'), /pasado por \*\*RD\$400\.00\*\*/);
  assert.match(budget({ monthlyLimit: null, spentThisMonth: 40 }), /no budget.*RD\$40\.00/);
  const card = { name: 'Visa', owed: 20_000, limit: 100_000, available: 80_000, dueDate: '2026-06-25', payToAvoidInterest: 20_000, minimumPayment: 1_000 };
  assert.match(writeAnswer('get_credit_cards', { cards: [card] }, context('es'))!, /debes \*\*RD\$20,000\.00\*\*.*a más tardar el 25 de junio de 2026/);
  assert.match(writeAnswer('get_credit_cards', { cards: [{ ...card, payToAvoidInterest: 0, isOverdue: true }] }, context('en'))!, /Nothing is due.*overdue/);
  assert.match(writeAnswer('get_credit_cards', { noData: true }, context('en'))!, /no credit cards/);
});

test('a tool without a template is left to the model', () => {
  assert.equal(writeAnswer('another_tool', {}, context('en')), undefined);
});

test('the language is the one of the message', () => {
  for (const text of ['¿Cuánto gasté?', 'cuanto gaste en uber este mes', 'mis ultimas 5 transacciones', 'y en mayo?']) assert.equal(languageOf(text, 'en'), 'es', text);
  for (const text of ['How much did I spend?', 'what did i buy at La Cassina yesterday', 'my last 5 transactions']) assert.equal(languageOf(text, 'es'), 'en', text);
  assert.deepEqual([languageOf('Uber?', 'es'), languageOf('Uber?', 'en')], ['es', 'en'], 'with no sign, the one of the profile');
});

test('days and amounts in words', () => {
  const phrase = (text: string) => [periodPhrase(text, TODAY, 'en'), periodPhrase(text, TODAY, 'es')];
  assert.deepEqual(phrase('2026-06-15 to 2026-06-15'), ['today (June 15, 2026)', 'hoy (15 de junio de 2026)']);
  assert.deepEqual(phrase('2026-06-14 to 2026-06-14'), ['yesterday (June 14, 2026)', 'ayer (14 de junio de 2026)']);
  assert.deepEqual(phrase('2026-02-01 to 2026-02-28'), ['in February 2026', 'en febrero de 2026']);
  assert.deepEqual(phrase('2026-02-01 to 2026-02-27'), ['from February 1, 2026 to February 27, 2026', 'del 1 de febrero de 2026 al 27 de febrero de 2026']);
  assert.deepEqual(phrase('2026-01-01 to 2026-06-15'), ['so far in 2026', 'en lo que va de 2026']);
  assert.deepEqual(phrase('2025-01-01 to 2025-12-31'), ['in 2025', 'en 2025']);
  assert.deepEqual(phrase('since 2026-05-01'), ['since May 1, 2026', 'desde el 1 de mayo de 2026']);
  assert.deepEqual(phrase('until 2026-05-01'), ['until May 1, 2026', 'hasta el 1 de mayo de 2026']);
  assert.deepEqual([money(-1_234.5, 'DOP'), money(20, 'USD'), money(5, 'CLP')], ['-RD$1,234.50', 'US$20.00', 'CLP 5.00']);
  assert.equal(plain('UBER *TRIP\n- x'), 'UBER TRIP - x');
});
