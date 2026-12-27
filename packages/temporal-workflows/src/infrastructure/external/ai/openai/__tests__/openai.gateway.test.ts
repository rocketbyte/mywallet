/**
 * Every call to a model is counted (openspec transaction-analysis, "AI usage is
 * measured").
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/infrastructure/external/ai/openai/__tests__/openai.gateway.test.ts
 *
 * Uses mongodb-memory-server and a local HTTP server in place of the provider.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { ToolsUnsupportedError } from '../../../../../application/interfaces/gateways/ai-gateway.interface';
import { AiUsage } from '../../../../../models/ai-usage.model';
import { Tenant } from '../../../../../models/tenant.model';
import { tokensUsedToday } from '../../../../../shared/ai-usage';
import { OpenAIGateway } from '../openai.gateway';

let mongod: MongoMemoryServer;
let provider: Server;
let gateway: OpenAIGateway;
let reply: { status: number; body: unknown };
let received: { tools?: unknown[]; messages: { content: string }[] };

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  provider = createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => (text += chunk));
    req.on('end', () => {
      received = JSON.parse(text);
      res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  const { port } = provider.address() as AddressInfo;
  gateway = new OpenAIGateway({ apiKey: 'fake', model: 'test-model', endpoint: `http://127.0.0.1:${port}` });
});
after(async () => {
  provider.close();
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  await Promise.all([AiUsage.deleteMany({}), Tenant.deleteMany({})]);
});

const request = (userId = 'u1') => ({
  caller: { userId, feature: 'classify_email' as const },
  systemPrompt: 'Answer with JSON',
  userPrompt: 'x'.repeat(400),
});
const completion = (content: string | null, usage?: object, tool_calls?: object[]) => ({
  status: 200,
  body: { id: 'c', choices: [{ index: 0, message: { role: 'assistant', content, tool_calls } }], usage },
});
const usage = () => AiUsage.find({}).select('-_id feature model tokensIn tokensOut calls failedCalls estimatedCalls').lean();

test('tokens in and out are recorded apart and added up by day, feature and model', async () => {
  reply = completion('{"ok": 1}', { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 });
  const result = await gateway.extractStructuredData(request());
  assert.deepEqual(result, { data: { ok: 1 }, usage: { tokensIn: 120, tokensOut: 8, isEstimate: false } });
  await gateway.extractStructuredData(request());
  const total = { feature: 'classify_email', model: 'test-model', tokensIn: 240, tokensOut: 16, calls: 2, failedCalls: 0, estimatedCalls: 0 };
  assert.deepEqual(await usage(), [total]);
  assert.equal(await tokensUsedToday('u1', 'classify_email'), 256);
  assert.equal(await tokensUsedToday('u1', 'chat'), 0);
  assert.equal(await tokensUsedToday('u2', 'classify_email'), 0);
});

test('a provider that reports nothing gets an estimate, marked as one', async () => {
  reply = completion('{"answer": "yes"}');
  const { usage: used } = await gateway.extractStructuredData(request());
  assert.equal(used.isEstimate, true);
  assert.ok(used.tokensIn > 100 && used.tokensIn < 150, `${used.tokensIn}`);
  assert.equal(used.tokensOut, 5);
  assert.equal((await usage())[0].estimatedCalls, 1);
});

test('a failed call is one request, and is recorded as failed', async () => {
  reply = { status: 503, body: { error: { message: 'down' } } };
  await assert.rejects(gateway.extractStructuredData(request()));
  const [row] = await usage();
  assert.equal(row.calls, 1);
  assert.equal(row.failedCalls, 1);
  assert.ok(row.tokensIn > 100);
});

test('the day is the tenant’s', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-06-11T02:00:00.000Z') });
  const primaryUserId = new mongoose.Types.ObjectId();
  await Tenant.create({ primaryUserId, type: 'individual', currency: 'DOP', timezone: 'America/Santo_Domingo' });
  reply = completion('{}', { prompt_tokens: 1, completion_tokens: 1 });
  await gateway.extractStructuredData(request(String(primaryUserId)));
  assert.equal((await AiUsage.findOne({}).lean())?.day, '2026-06-10');
});

test('tools are sent and their calls returned; a provider without tools is told apart', async () => {
  const tools = [{ name: 'rows', description: 'd', parameters: { type: 'object' } }];
  reply = completion(null, undefined, [{ id: 'c1', type: 'function', function: { name: 'rows', arguments: '{"a":1}' } }]);
  const { toolCalls } = await gateway.chatWithTools({ ...request(), tools });
  assert.deepEqual(toolCalls, [{ id: 'c1', name: 'rows', arguments: '{"a":1}' }]);
  assert.equal(received.tools?.length, 1);
  reply = { status: 400, body: { error: { message: 'tools are not supported' } } };
  await assert.rejects(gateway.chatWithTools({ ...request(), tools }), ToolsUnsupportedError);
});

test('an answer that is not JSON has no data, and still counts', async () => {
  reply = completion('I think so', { prompt_tokens: 5, completion_tokens: 3 });
  assert.equal((await gateway.extractStructuredData(request())).data, null);
  assert.equal((await usage())[0].tokensOut, 3);
});
