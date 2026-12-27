/**
 * What protects the API whatever the endpoint: input checks, the error shape, logs,
 * limits, required settings and shutdown. Requirements: openspec api-conventions.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/protection.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import express from 'express';
import mongoose from 'mongoose';
import { assertProductionSettings } from '../config/environment';
import { errorHandler } from '../middleware/error-handler';
import { API_LIMIT, addressKey, limitPerMinute } from '../middleware/rate-limit';
import { ChatService } from '../services/chat/chat.service';
import { stopServer } from '../shutdown';
import { logger } from '../utils/logger';
import { Transaction } from '../../../temporal-workflows/src/models';

const USER = String(new mongoose.Types.ObjectId());
const TX = { merchant: 'Shop', amount: 10, category: 'food', transactionDate: '2026-06-01T12:00:00Z' };

let api: TestApi;

before(async () => {
  api = await startTestApi();
});
after(() => api.stop());
beforeEach(() => Transaction.deleteMany({}));

/** Runs `action` and returns every log line it causes, as text. */
async function logsOf(action: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const keep = (line: unknown) => lines.push(JSON.stringify(line)) > 0;
  const { level } = logger;
  logger.level = 'debug';
  logger.on('data', keep);
  try {
    await action();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    logger.off('data', keep);
    logger.level = level;
  }
  return lines.join('\n');
}

test('invalid input is a 400 that names the field, and nothing is stored', async () => {
  const cases: [object, string][] = [
    [{ ...TX, amount: 'abc' }, 'amount'],
    [{ ...TX, amount: 1e300 }, 'amount'],
    [{ ...TX, transactionDate: 'yesterday' }, 'transactionDate'],
    [{ ...TX, category: 'unknown' }, 'category'],
    [{ ...TX, note: 'x'.repeat(1001) }, 'note'],
    [{ ...TX, merchant: { $ne: '' } }, 'merchant'],
    [{ ...TX, merchant: '  ' }, 'merchant'],
    [{ ...TX, transaction_date: '2026-06-01' }, 'transaction_date'],
  ];
  for (const [body, field] of cases) {
    const res = await api.call('POST', '/transactions', body, { user: USER });
    assert.equal(res.status, 400, field);
    assert.equal(res.body.error, 'ValidationError');
    assert.match(res.body.message, new RegExp(field));
    assert.equal(res.body.details[0].field, field);
  }
  assert.equal(await Transaction.countDocuments({}), 0);
});

test('invalid queries are a 400, and a limit above the maximum is lowered to it', async () => {
  for (const query of ['limit=0', 'offset=-1', 'startDate=2026-02-30', 'startDate=2026-06-02&endDate=2026-06-01', 'category[$ne]=x']) {
    assert.equal((await api.call('GET', `/transactions?${query}`, undefined, { user: USER })).status, 400, query);
  }
  const { body } = await api.call('GET', '/transactions?limit=5000', undefined, { user: USER });
  assert.equal(body.pagination.limit, 200);
});

test('an unusable body and an unknown endpoint use the same error shape', async () => {
  const send = (body: string | Buffer, headers = {}) =>
    fetch(`${api.base}/transactions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': USER, ...headers },
      body,
    });
  const large = JSON.stringify({ note: 'x'.repeat(300_000) });
  const cases: [Response, number, string][] = [
    [await send('{"merchant": "Secret Shop"'), 400, 'ValidationError'],
    [await send(large), 413, 'PayloadTooLarge'],
    // Counted after decompression, so a small request cannot expand into a huge one.
    [await send(gzipSync(large), { 'content-encoding': 'gzip' }), 413, 'PayloadTooLarge'],
    [await fetch(`${api.base}/nothing-here`, { headers: { 'x-test-user': USER } }), 404, 'NotFound'],
  ];
  for (const [res, status, code] of cases) {
    const body = (await res.json()) as Record<string, string>;
    assert.equal(res.status, status);
    assert.equal(body.error, code);
    assert.ok(body.message);
    assert.equal(body.requestId, res.headers.get('x-request-id'));
    assert.doesNotMatch(JSON.stringify(body), /Secret Shop/);
  }
});

test('an unexpected failure shows a generic message; the detail is only in the logs', async () => {
  const failure = new Error('connect ECONNREFUSED mongodb://10.0.0.5:27017');
  const find = mock.method(Transaction, 'aggregate', () => Promise.reject(failure));
  let res!: Awaited<ReturnType<typeof api.call>>;
  const logs = await logsOf(async () => {
    res = await api.call('GET', '/transactions', undefined, { user: USER });
  });
  find.mock.restore();
  assert.equal(res.status, 500);
  assert.deepEqual(Object.keys(res.body).sort(), ['error', 'message', 'requestId']);
  assert.doesNotMatch(JSON.stringify(res.body), /ECONN|10\.0|mongodb/);
  assert.match(logs, /ECONNREFUSED/);
  assert.ok(logs.includes(res.body.requestId));
});

test('a failure of the AI provider reaches the user without its detail', async () => {
  const failing = mock.method(ChatService.prototype, 'stream', () => {
    throw new Error('LLM gateway error (model="secret-model", baseURL="http://litellm:4000")');
  });
  let res!: Awaited<ReturnType<typeof api.call>>;
  const logs = await logsOf(async () => {
    res = await api.call('POST', '/chat', { message: 'hi' }, { user: USER });
  });
  failing.mock.restore();
  const event = JSON.parse(res.body.split('data: ')[1]);
  assert.equal(event.type, 'error');
  assert.equal(event.requestId, res.headers.get('x-request-id'));
  assert.doesNotMatch(res.body, /secret-model|litellm/);
  assert.match(logs, /secret-model/);
});

test('logs hold the route, the status and the ids, never what the request carries', async () => {
  const logs = await logsOf(async () => {
    const { body } = await api.call('POST', '/transactions', { ...TX, merchant: 'Farmacia Norte', amount: 7351 }, { user: USER });
    await api.call('GET', '/transactions?search=Farmacia', undefined, { user: USER });
    await api.call('PATCH', `/transactions/${body.transaction.id}`, { note: 'private words' }, { user: USER });
    await api.call('GET', '/transactions?search=Farmacia&limit=0', undefined, { user: USER });
  });
  assert.doesNotMatch(logs, /farmacia|7351|private words/i);
  const lines = logs.split('\n').map((line) => JSON.parse(line));
  const edit = lines.find((line) => line.method === 'PATCH');
  assert.equal(edit.route, '/api/transactions/:id');
  assert.equal(edit.status, 200);
  assert.equal(edit.userId, USER);
  assert.equal(typeof edit.durationMs, 'number');
  assert.ok(edit.requestId);
});

/** An app with a limit of two requests, behind one trusted proxy. */
async function limitedApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, _res, next) => {
    const id = req.header('x-test-user');
    if (id) req.user = { id, authUid: id, provider: 'test' };
    next();
  });
  app.use(limitPerMinute(2));
  app.get('/', (_req, res) => void res.json({}));
  app.use(errorHandler);
  const server = await new Promise<Server>((resolve) => {
    const s: Server = app.listen(0, () => resolve(s));
  });
  const get = (headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { headers });
  return { get, close: () => server.close() };
}

test('users behind one address have separate limits, and a 429 says when to return', async () => {
  const { get, close } = await limitedApp();
  const from = (user: string) => get({ 'x-forwarded-for': '203.0.113.9', 'x-test-user': user });
  assert.deepEqual([(await from('a')).status, (await from('a')).status], [200, 200]);
  const limited = await from('a');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal(((await limited.json()) as { error: string }).error, 'TooManyRequests');
  assert.equal((await from('b')).status, 200);
  close();
});

test('Gmail notifications, which share a few addresses, are not held to the general limit', async () => {
  const statuses = new Set<number>();
  for (let i = 0; i <= API_LIMIT; i++) statuses.add((await api.call('POST', '/gmail/webhook', {})).status);
  assert.equal(statuses.has(429), false, [...statuses].join());
});

test('signed-out callers are limited by the address the proxy saw, not by one they write', async () => {
  const { get, close } = await limitedApp();
  const from = (forwarded: string) => get({ 'x-forwarded-for': forwarded });
  // The proxy adds the real address at the end; anything before it was sent by the client.
  await from('1.1.1.1, 203.0.113.9');
  await from('2.2.2.2, 203.0.113.9');
  assert.equal((await from('3.3.3.3, 203.0.113.9')).status, 429);
  assert.equal((await from('198.51.100.7')).status, 200);
  close();
});

test('an IPv6 network counts as one address', () => {
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), addressKey('2001:db8:1:2:bbbb::2'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('::ffff:203.0.113.9'), '203.0.113.9');
});

test('production does not start without its protection settings, and names the one missing', () => {
  const complete: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    MONGODB_URI: 'x',
    TOKEN_ENCRYPTION_KEY: 'x',
    PUBSUB_VERIFICATION_AUDIENCE: 'x',
    PUBSUB_SERVICE_ACCOUNT_EMAIL: 'x',
    FIREBASE_PROJECT_ID: 'x',
    FIREBASE_CLIENT_EMAIL: 'x',
    FIREBASE_PRIVATE_KEY: 'x',
  };
  assert.doesNotThrow(() => assertProductionSettings(complete));
  for (const name of Object.keys(complete).filter((key) => key !== 'NODE_ENV')) {
    assert.throws(() => assertProductionSettings({ ...complete, [name]: ' ' }), new RegExp(name));
  }
  assert.throws(() => assertProductionSettings({ ...complete, AUTH_BYPASS: 'true' }), /AUTH_BYPASS/);
  assert.doesNotThrow(() => assertProductionSettings({ NODE_ENV: 'development' }));
});

test('stopping lets an open request finish and accepts no new one', async () => {
  let finish!: () => void;
  const started = new Promise<void>((onStart) => {
    finish = onStart;
  });
  let answer!: () => void;
  const server = createServer((_req, res) => {
    answer = () => res.end('complete');
    finish();
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const open = fetch(url).then((res) => res.text());
  await started;
  const stopped = stopServer(server);
  await assert.rejects(fetch(url));
  answer();
  assert.equal(await open, 'complete');
  await stopped;
});

test('stopping does not wait for ever', async () => {
  const server = createServer(() => {});
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const open = fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`).catch(() => 'cut');
  await new Promise((resolve) => setTimeout(resolve, 50));
  await stopServer(server, 50);
  assert.equal(await open, 'cut');
});
