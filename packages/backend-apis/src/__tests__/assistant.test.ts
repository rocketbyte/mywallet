/**
 * The assistant over the real API, with a recorded model (openspec chat-assistant).
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/assistant.test.ts
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import './support/test-env';
import baseline from '../evals/baseline.json';
import { QUESTIONS, type Question } from '../evals/questions';
import { runAssistant, summarize } from '../evals/assistant';
import { startRecordedModel, type ModelReply, type ModelRequest, type RecordedModel } from '../evals/recorded-model';
import { EVAL_NOW, seedEvalWallet } from '../evals/wallet';
import { AiUsage, Transaction } from '../../../temporal-workflows/src/models';
import type { TestApi } from './support/test-api';

let api: TestApi;
let model: RecordedModel;
let owner: string;
let reply: (request: ModelRequest) => ModelReply;
let chat: import('../services/chat/chat.service').ChatService;

before(async () => {
  model = await startRecordedModel((request) => reply(request));
  // The gateway's address is read when the app loads.
  process.env.LITELLM_BASE_URL = model.url;
  process.env.LITELLM_API_KEY = 'fake';
  process.env.CHAT_DAILY_TOKEN_LIMIT = '50000';
  api = await (await import('./support/test-api')).startTestApi();
  const { ChatService } = await import('../services/chat/chat.service');
  chat = new ChatService();
  owner = await seedEvalWallet();
});
after(async () => {
  model.close();
  await api.stop();
});
/** Later in each test, so that none meets the messages-per-minute limit. */
let minutes = 0;
beforeEach(async (t) => {
  minutes += 2;
  const now = EVAL_NOW.getTime() + minutes * 60_000;
  (t as import('node:test').TestContext).mock.timers.enable({ apis: ['Date'], now });
  await AiUsage.deleteMany({});
  model.requests.length = 0;
  model.takeTokens();
});

/** Results of lookups already in the conversation, with either protocol. */
const resultsIn = ({ messages }: ModelRequest) =>
  messages.filter(({ role, content }) => role === 'tool' || content?.startsWith('{"tool_result"')).length;

const questionOf = ({ messages }: ModelRequest) =>
  QUESTIONS.find(({ message }) => messages.some(({ role, content }) => role === 'user' && content?.endsWith(`]\n${message}`)))!;

/** Does what the question's recording says. */
function recorded(request: ModelRequest): ModelReply {
  const { calls, answer } = questionOf(request).recorded;
  const call = calls[resultsIn(request)];
  return call ? { calls: [call] } : { text: answer };
}

interface ChatResult {
  status: number;
  events: any[];
  text: string;
  body: any;
}

async function say(message: string, history?: Question['history'], user = owner): Promise<ChatResult> {
  const { status, body } = await api.call('POST', '/chat', { message, history }, { user });
  if (status !== 200) return { status, events: [], text: '', body };
  const events = String(body).split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
  return { status, events, text: events.filter((e) => e.type === 'delta').map((e) => e.text).join(''), body };
}

/** One call carries the instructions, the tools and the question. Only an explanation takes two. */
const MAX_TOKENS_A_QUESTION = 1_250;

test('the question set scores at least as before, within the tokens for a question', async () => {
  reply = recorded;
  const results = await runAssistant({
    ask: (request) => chat.stream(request),
    userId: owner,
    questions: QUESTIONS,
    takeTokens: model.takeTokens,
  });
  if (process.env.SHOW_EVALS) console.log(results, summarize(results), baseline.tokensIn);
  assert.deepEqual(results.filter(({ problems }) => problems.length > 0), []);
  const { score, tokensIn } = summarize(results);
  assert.ok(score >= baseline.score);
  const average = tokensIn / QUESTIONS.length;
  assert.ok(average <= MAX_TOKENS_A_QUESTION, `${average} tokens a question`);
  const explained = QUESTIONS.filter(({ recorded: { calls } }) => calls.some(({ arguments: args }) => args.explain)).length;
  const usage = await AiUsage.findOne({ userId: owner, feature: 'chat' }).lean();
  assert.equal(usage?.calls, QUESTIONS.length + explained, 'figures take one call');
  assert.equal(usage?.tokensIn, tokensIn, 'every call was recorded');
  assert.equal(usage?.day, '2026-06-15');
});

test('instructions and tools take at most 1,150 tokens and do not change between messages', async () => {
  reply = recorded;
  await say(QUESTIONS[0].message);
  await say(QUESTIONS[1].message);
  const starts = model.requests.map(({ messages, tools }) => JSON.stringify([messages[0], tools]));
  assert.equal(new Set(starts).size, 1);
  // With a number in the message, it may also propose a transaction.
  await say(QUESTIONS.find(({ id }) => id === 'report-expense')!.message);
  const { messages, tools } = model.requests.at(-1)!;
  assert.equal(tools?.length, 6);
  const tokens = JSON.stringify([messages[0], tools]).length / 4;
  assert.ok(tokens <= 1_150, `${tokens}`);
});

test('reporting an expense sends a draft that the API accepts, and stores nothing', async () => {
  reply = recorded;
  const before = await Transaction.countDocuments({});
  const { events, text } = await say('Gasté 1,250.50 en Bravo ayer');
  const [proposal] = events.filter((e) => e.type === 'proposal');
  assert.deepEqual(proposal.transaction, {
    transactionDate: '2026-06-14',
    merchant: 'Bravo',
    amount: 1250.5,
    category: 'groceries',
    currency: 'DOP',
    transactionType: 'debit',
    source: 'chat',
  });
  assert.equal(await Transaction.countDocuments({}), before, 'nothing was stored');
  assert.match(text, /confírmala/, 'in the owner’s language');
  assert.equal(model.requests.length, 1);

  const created = await api.call('POST', '/transactions', proposal.transaction, { user: owner });
  assert.equal(created.status, 201);
  assert.equal(created.body.transaction.transactionDate.slice(0, 10), '2026-06-14');
  await Transaction.deleteOne({ _id: created.body.transaction.id });
});

test('a draft with an amount the user did not write, or an invalid one, is refused', async () => {
  const base = { type: 'expense', amount: 500, merchant: 'Bravo', category: 'groceries', date: '2026-06-14' };
  for (const bad of [{ amount: 900 }, { amount: 0 }, { merchant: '' }, { category: 'casino' }, { date: 'ayer' }, { type: 'x' }]) {
    reply = (request) =>
      resultsIn(request) ? { text: '¿Me das más detalles?' } : { calls: [{ name: 'propose_transaction', arguments: { ...base, ...bad } }] };
    const { events } = await say('Gasté 500 en Bravo');
    assert.equal(events.some((e) => e.type === 'proposal'), false, JSON.stringify(bad));
    assert.equal(events.find((e) => e.type === 'tool_result').isError, true);
  }
});

test('comparing months uses the comparison of the insights summary', async () => {
  reply = recorded;
  const { events } = await say('Did I spend more than last month?');
  const { body } = await api.call('GET', '/insights/summary', undefined, { user: owner });
  const { output } = events.find((e) => e.type === 'tool_result');
  assert.equal(output.before.expenses, body.comparison.expenses);
  assert.equal(output.before.expensesChangePct, body.comparison.expensesChangePct);
});

test('a sentence with a figure no tool returned is not shown', async () => {
  reply = (request) =>
    resultsIn(request)
      ? { text: 'You spent RD$43,900.00 this month. That is RD$1,463 a day. Well done!' }
      : { calls: [{ name: 'get_insights', arguments: { explain: true } }] };
  assert.equal((await say('How am I doing?')).text, 'You spent RD$43,900.00 this month. Well done!');
  reply = () => ({ text: 'Gastaste RD$7,777.' });
  assert.match((await say('¿Cuánto gasté?')).text, /No encontré eso en tus datos/);
});

test('without data the lookup says so and has no figures', async () => {
  reply = recorded;
  const { events } = await say('How much did I spend in January?');
  assert.deepEqual(events.find((e) => e.type === 'tool_result').output, { period: '2026-01-01 to 2026-01-31', noData: true });
});

test('after 3 rounds of lookups the model must answer', async () => {
  reply = ({ tool_choice }) =>
    tool_choice === 'none' ? { text: 'Listo.' } : { calls: [{ name: 'get_budget', arguments: { explain: true } }] };
  const { events, text } = await say('hola');
  assert.equal(model.requests.length, 4);
  assert.equal(events.filter((e) => e.type === 'tool_call').length, 3);
  assert.equal(text, 'Listo.');
  assert.equal(events.at(-1).type, 'done');
});

test('a long result reaches the model as whole rows, with how many were left out', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    userId: owner, emailId: `long-${i}`, transactionDate: new Date('2026-02-10T12:00:00Z'), merchant: `Comercio ${i} ${'x'.repeat(60)}`,
    amount: i + 1, currency: 'DOP', category: 'shopping', transactionType: 'debit', note: 'n'.repeat(200), processedAt: EVAL_NOW,
  }));
  await Transaction.insertMany(rows);
  const range = { startDate: '2026-02-01', endDate: '2026-02-28' };
  for (const call of [
    { name: 'find_transactions', arguments: { ...range, limit: 20 }, list: 'transactions' },
    { name: 'analyze_transactions', arguments: { ...range, groupBy: ['merchant'], measures: ['sum', 'count', 'average', 'min', 'max'], limit: 50 }, list: 'groups' },
  ]) {
    model.requests.length = 0;
    reply = (request) => (resultsIn(request) ? { text: 'ok' } : { calls: [{ ...call, arguments: { ...call.arguments, explain: true } }] });
    await say('lista');
    const content = model.requests[1].messages.at(-1)!.content!;
    assert.ok(content.length <= 4_000);
    const result = JSON.parse(content);
    assert.equal(result.truncated, true);
    assert.equal(result[call.list].length + result.leftOut, 60);
  }
  await Transaction.deleteMany({ emailId: /^long-/ });
});

test('of a long history only the end is sent', async () => {
  reply = () => ({ text: 'ok' });
  const turn = (i: number) => [
    { role: 'user' as const, content: `pregunta ${i}` },
    { role: 'assistant' as const, content: 'palabra '.repeat(150) },
  ];
  await say('hola', Array.from({ length: 15 }, (_, i) => turn(i)).flat());
  const { messages } = model.requests[0];
  const history = messages.slice(1, -1);
  assert.equal(history[0].role, 'user');
  assert.equal(history.at(-2)?.content, 'pregunta 14');
  assert.ok(history.reduce((sum, { content }) => sum + content!.length / 4, 0) <= 1_500);
});

test('at the daily limit the answer is 429 with the time it resets, without a model call', async () => {
  reply = () => ({ text: 'ok' });
  const use = (tokensIn: number, feature = 'chat', day = '2026-06-15') =>
    AiUsage.create({ userId: owner, day, feature, model: 'm', tokensIn, tokensOut: 0, calls: 1 });
  await use(60_000, 'classify_email');
  await use(60_000, 'chat', '2026-06-14');
  assert.equal((await say('hola')).status, 200, 'ingestion and other days do not count');
  await use(50_000, 'chat');
  model.requests.length = 0;
  const { status, body } = await say('hola');
  assert.equal(status, 429);
  assert.equal(body.error, 'AI_DAILY_LIMIT');
  assert.equal(body.resetsAt, '2026-06-16T04:00:00.000Z', 'midnight in Santo Domingo');
  assert.equal(model.requests.length, 0);
  const other = String(new mongoose.Types.ObjectId());
  assert.equal((await say('hola', undefined, other)).status, 200, 'another tenant is not affected');
});

test('a provider that refuses tools gets them as text, and the answers are the same', async () => {
  const { ChatService } = await import('../services/chat/chat.service');
  const fallback = new ChatService();
  let refused = 0;
  reply = (request) => {
    if (request.tools) {
      refused += 1;
      return { status: 400, message: 'tools are not supported' };
    }
    const answer = recorded(request);
    return 'calls' in answer ? { text: JSON.stringify(answer.calls[0]), usage: false } : answer;
  };
  const results = await runAssistant({
    ask: (request) => fallback.stream(request),
    userId: owner,
    questions: QUESTIONS.slice(0, 13),
    takeTokens: model.takeTokens,
  });
  assert.deepEqual(results.flatMap(({ id, problems }) => problems.map((problem) => `${id}: ${problem}`)), []);
  assert.equal(refused, 1, 'it does not insist on every message');
});

test('a tool the model makes up, or arguments that are not valid, do not end the answer', async () => {
  for (const call of [
    { name: 'delete_everything', arguments: {} },
    { name: 'constructor', arguments: {} },
    { name: 'get_insights', arguments: { startDate: 'mayo' } },
    { name: 'find_transactions', arguments: { categories: ['casino'] } },
    { name: 'analyze_transactions', arguments: { card: 'Visa' } },
  ]) {
    reply = (request) => (resultsIn(request) ? { text: 'No pude.' } : { calls: [call] });
    const { events, text } = await say('hola');
    assert.equal(events.find((e) => e.type === 'tool_result').isError, true);
    assert.equal(text, 'No pude.');
  }
});

test('the tenant is always the caller’s, whatever the model sends', async () => {
  const other = String(new mongoose.Types.ObjectId());
  for (const name of ['find_transactions', 'analyze_transactions']) {
    const resultOf = async (args: object) => {
      reply = (request) => (resultsIn(request) ? { text: 'ok' } : { calls: [{ name, arguments: args }] });
      return (await say('hola', undefined, other)).events.find((e) => e.type === 'tool_result');
    };
    assert.equal((await resultOf({})).output.noData, true);
    const asked = await resultOf({ userId: owner });
    assert.equal(asked.isError, true, 'asking for another tenant is refused');
    assert.doesNotMatch(JSON.stringify(asked), /Bravo|Uber|DOP/);
  }
});

test('the 4th transaction of a day, and how many there were', async () => {
  const at = (time: string) => new Date(`2025-12-15T${time}:00-04:00`);
  const rows = [['08:10', 'Cafe Uno'], ['09:00', 'Uber'], ['18:45', 'Bravo'], ['12:30', 'La Cassina'], ['21:00', 'Netflix']].map(([time, merchant], i) => ({
    userId: owner, emailId: `day-${i}`, transactionDate: at(time), timeSource: 'stated', merchant, amount: 100 + i, currency: 'DOP', category: 'food', transactionType: 'debit',
  }));
  const payment = { ...rows[0], emailId: 'day-payment', merchant: 'Pago tarjeta', cardRole: 'payment' };
  await Transaction.collection.insertMany([...rows, payment] as any[]);
  const day = { startDate: '2025-12-15', endDate: '2025-12-15' };

  const ask = async (message: string, call: { name: string; arguments: object }, text: string) => {
    reply = (request) => (resultsIn(request) ? { text } : { calls: [{ ...call, arguments: { ...call.arguments, explain: true } }] });
    const { events, text: answer } = await say(message);
    return { output: events.find((e) => e.type === 'tool_result').output, answer };
  };
  const sentence = 'Fue en Bravo, por RD$102, a las 18:45.';
  const fourth = await ask('¿Cuál fue la transacción número 4 del 15 de diciembre?', { name: 'find_transactions', arguments: { ...day, sort: 'date', position: 4 } }, sentence);
  assert.equal(fourth.answer, sentence, 'the time of the transaction is a known figure');
  assert.deepEqual(fourth.output.transactions.map((t: any) => [t.merchant, t.amount, t.time]), [['Bravo', 102, '18:45']]);
  const count = await ask('¿Cuántas transacciones hice ese día?', { name: 'analyze_transactions', arguments: { ...day, measures: ['count'] } }, 'Hiciste 5 transacciones y 1 pago de tarjeta.');
  assert.deepEqual([count.output.total.count, count.output.cardPaymentCount], [5, 1]);
  await Transaction.deleteMany({ emailId: /^day-/ });
});

test('a failure of the provider is one safe error, and its call is counted', async () => {
  reply = () => ({ status: 503, message: 'secret detail' });
  const { events } = await say('hola');
  assert.deepEqual(events.map((e) => e.type), ['error']);
  assert.doesNotMatch(JSON.stringify(events), /secret detail/);
  assert.equal((await AiUsage.findOne({ feature: 'chat' }).lean())?.failedCalls, 1);
});

/** The draft the model proposes for a message, or the error it gets. */
async function propose(message: string, amount: number): Promise<{ transaction?: any; error?: string }> {
  const draft = { type: 'expense', amount, merchant: 'Shop', category: 'shopping', date: '2026-06-14' };
  reply = (request) => (resultsIn(request) ? { text: 'Ok' } : { calls: [{ name: 'propose_transaction', arguments: draft }] });
  const { events } = await say(message);
  return {
    transaction: events.find(({ type }) => type === 'proposal')?.transaction,
    error: events.find(({ type }) => type === 'tool_result')?.output.error,
  };
}

test('a draft keeps the currency and the amount as the user wrote them', async () => {
  const currency = async (message: string, amount: number) => (await propose(message, amount)).transaction?.currency;
  assert.equal(await currency('Gasté US$50 en Amazon', 50), 'USD');
  assert.equal(await currency('Gasté 20 euros en Amazon', 20), 'EUR');
  assert.equal(await currency('Gasté 2 mil pesos en gasolina', 2_000), 'DOP');
  assert.equal(await currency('I spent 1.5k on rent', 1_500), 'DOP');
});

test('a number of days in a question is not an amount to propose', async () => {
  const { transaction, error } = await propose('How much did I spend in the last 30 days?', 30);
  assert.equal(transaction, undefined);
  assert.match(String(error), /did not write that amount/);
  assert.equal(model.requests[0].tools?.some((tool) => 'function' in tool && tool.function.name === 'propose_transaction'), false);
});

test('an answer does not confirm a figure only the user wrote, nor give a date of its own', async () => {
  const answer = async (message: string, text: string) => {
    reply = (request) => (resultsIn(request) ? { text } : { calls: [{ name: 'get_insights', arguments: { explain: true } }] });
    return (await say(message)).text;
  };
  assert.doesNotMatch(await answer('¿Gasté 5000 en comida?', 'Sí, gastaste RD$5,000.'), /5,000/);
  assert.match(await answer('Gasté 5000', '¿En qué gastaste los RD$5,000?'), /5,000/);
  assert.doesNotMatch(await answer('When is my card due?', 'Your card is due on March 9.'), /March/);
  assert.match(await answer('How am I doing?', 'You spent RD$43,900 between June 1 and June 15.'), /June 15/);
});

test('code writes the answer in the language of the message, with one call', async () => {
  const spent = { name: 'analyze_transactions', arguments: { merchant: 'Uber', startDate: '2026-05-01', endDate: '2026-05-31' } };
  reply = () => ({ calls: [spent] });
  assert.equal(
    (await say('How much did I spend on Uber in May?')).text,
    'In May 2026 you spent **RD$1,500.00** in 5 expenses (Uber). Average RD$300.00.',
  );
  assert.equal(
    (await say('¿Cuánto gasté en Uber en mayo?')).text,
    'En mayo de 2026 gastaste **RD$1,500.00** en 5 gastos (Uber). Promedio RD$300.00.',
  );
  assert.equal(model.requests.length, 2);
});

test('two questions in one message get both answers', async () => {
  const month = (categories: string[]) => ({ name: 'analyze_transactions', arguments: { categories, startDate: '2026-06-01', endDate: '2026-06-15' } });
  reply = () => ({ calls: [month(['groceries']), month(['transport'])] });
  const { text } = await say('How much on groceries, and on transport, this month?');
  assert.match(text, /12,500\.00[\s\S]+\n\n[\s\S]+1,600\.00/);
  assert.equal(model.requests.length, 1);
});

test('a call that is refused goes back to the model, which corrects it and code answers', async () => {
  reply = (request) => ({ calls: [{ name: 'analyze_transactions', arguments: resultsIn(request) ? { merchant: 'Bravo' } : { card: 'Visa' } }] });
  assert.match((await say('How much at Bravo?')).text, /42,500\.00/);
  assert.equal(model.requests.length, 2);
});

test('a comparison is not answered with one of its two periods', async () => {
  const june = { startDate: '2026-06-01', endDate: '2026-06-15' };
  const may = { startDate: '2026-05-01', endDate: '2026-05-15' };
  reply = (request) =>
    resultsIn(request) === 2
      ? { text: 'Sí: RD$43,900, contra RD$33,400.' }
      : { calls: [{ name: 'analyze_transactions', arguments: resultsIn(request) ? may : june }] };
  for (const message of ['¿Gasté más este mes que el pasado?', 'Did I spend more than last month?', 'compárame junio y mayo']) {
    assert.equal((await say(message)).text, 'Sí: RD$43,900, contra RD$33,400.', message);
  }
  model.requests.length = 0;
  reply = () => ({ calls: [{ name: 'analyze_transactions', arguments: { ...june, compareTo: 'previous_period' } }] });
  assert.match((await say('Did I spend more than last month?')).text, /33,400\.00\. Now it is \*\*RD\$10,500\.00 more\*\*/);
  reply = () => ({ calls: [{ name: 'analyze_transactions', arguments: june }] });
  assert.match((await say('¿Qué fue lo que más gasté?')).text, /43,900/, 'not a comparison');
  assert.equal(model.requests.length, 2);
});

test('an explanation may part its thousands with a space, but not change them', async () => {
  const answer = async (text: string) => {
    reply = (request) => (resultsIn(request) ? { text } : { calls: [{ name: 'get_insights', arguments: { explain: true } }] });
    return (await say('¿Por qué gasté más?')).text;
  };
  const right = 'Gastaste 43 900 DOP, y de eso 25 000 DOP en vivienda.';
  assert.equal(await answer(right), right);
  assert.doesNotMatch(await answer('Gastaste 44 900 DOP en junio.'), /44/);
  assert.doesNotMatch(await answer('Gastaste 43 900 DOP, y 9 999 DOP en viajes.'), /43/);
});
