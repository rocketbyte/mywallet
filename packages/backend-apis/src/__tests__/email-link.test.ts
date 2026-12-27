/**
 * Linking a mailbox, from the request to the page the provider returns to. Google and
 * Temporal are replaced. Requirements: openspec email-ingestion-gmail.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/email-link.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { gmailProvider } from '../providers';
import { EmailLinkRequest } from '../../../temporal-workflows/src/models';

const USER = String(new mongoose.Types.ObjectId());
const OTHER = String(new mongoose.Types.ObjectId());
const EMAIL = 'ana@example.com';
const TOKEN = 'refresh-token-value';

let api: TestApi;
let granted: string;
let linked: { userId: string; email: string }[];

before(async () => {
  process.env.GMAIL_CLIENT_ID = 'client';
  api = await startTestApi();
});
after(() => api.stop());

beforeEach(async () => {
  await EmailLinkRequest.deleteMany({});
  granted = EMAIL;
  linked = [];
  mock.method(gmailProvider, 'exchangeCode', async () => ({ email: granted, refreshToken: TOKEN }));
  mock.method(gmailProvider, 'linkAccount', async (input: { userId: string; email: string }) => {
    linked.push({ userId: input.userId, email: input.email });
    return { userId: input.userId, workflowId: 'w' };
  });
});
afterEach(() => mock.restoreAll());

async function start(): Promise<string> {
  const { status, body } = await api.call('POST', '/auth/connect', { email: EMAIL, provider: 'gmail' }, { user: USER });
  assert.equal(status, 200);
  return new URL(body.authUrl).searchParams.get('state')!;
}

const finish = (query: Record<string, string>) =>
  api.call('GET', `/auth/gmail/callback?${new URLSearchParams(query).toString()}`);

test('the mailbox is linked to the user who started, once, and no credential is shown', async () => {
  const state = await start();
  const decoded = JSON.parse(Buffer.from(state, 'base64url').toString());
  assert.equal(decoded.userId, USER);
  assert.equal(decoded.email, EMAIL);

  const page = await finish({ code: 'c', state });
  assert.equal(page.status, 200);
  assert.deepEqual(linked, [{ userId: USER, email: EMAIL }]);
  assert.doesNotMatch(page.body, new RegExp(`${TOKEN}|${USER}`));

  const again = await finish({ code: 'c', state });
  assert.equal(again.status, 400);
  assert.match(again.body, /start again/);
  assert.equal(linked.length, 1);
});

test('an altered, unknown or missing state links nothing', async () => {
  const decoded = JSON.parse(Buffer.from(await start(), 'base64url').toString());
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const states = [
    encode({ ...decoded, nonce: 'guess' }),
    encode({ userId: OTHER, email: EMAIL, provider: 'gmail' }),
    encode(null),
    'not-json',
    // Last, because the real code is used up by the first attempt that carries it.
    encode({ ...decoded, userId: OTHER }),
  ];
  for (const state of states) assert.equal((await finish({ code: 'c', state })).status, 400);
  assert.equal((await finish({ code: 'c' })).status, 400);
  assert.deepEqual(linked, []);
});

test('a request older than ten minutes links nothing', async () => {
  const state = await start();
  const { expiresAt } = (await EmailLinkRequest.findOne().lean())!;
  const minutes = (expiresAt.getTime() - Date.now()) / 60_000;
  assert.ok(minutes > 9.9 && minutes <= 10);
  await EmailLinkRequest.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
  assert.equal((await finish({ code: 'c', state })).status, 400);
  assert.deepEqual(linked, []);
});

test('authorizing another mailbox links nothing', async () => {
  granted = 'someone-else@example.com';
  assert.equal((await finish({ code: 'c', state: await start() })).status, 400);
  assert.deepEqual(linked, []);
});

test('what the provider sends back is never printed, and a failure shows no detail', async () => {
  const refused = await finish({ error: '<script>alert(1)</script>', state: await start() });
  assert.equal(refused.status, 400);
  assert.doesNotMatch(refused.body, /<script>|alert/);

  mock.method(gmailProvider, 'exchangeCode', async () => Promise.reject(new Error('invalid client secret')));
  const failed = await finish({ code: 'c', state: await start() });
  assert.equal(failed.status, 500);
  assert.doesNotMatch(failed.body, /secret/);
});
