/**
 * Mailbox credentials at rest: the cipher, and the sync activities that store them.
 * Requirement: openspec email-ingestion-gmail, "Credentials are encrypted at rest".
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/infrastructure/security/__tests__/credential-cipher.test.ts
 */
import 'reflect-metadata';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Context } from '@temporalio/activity';
import type { DependencyContainer } from 'tsyringe';
import { GmailAccount } from '../../../models';
import { createSyncActivities } from '../../temporal/activities/sync.activities';
import { assertEncryptionKeys, decryptCredential, encryptCredential, needsEncryption } from '../credential-cipher';

const KEY_A = Buffer.alloc(32, 1).toString('base64');
const KEY_B = Buffer.alloc(32, 2).toString('hex');
const USER = 'user-1';
const HOUR = 3_600_000;

/** What the fake Google was asked with, and what it answers. */
let usedRefreshToken: string | undefined;
let usedAccessToken: string | undefined;
const gateway = {
  async refreshAccessToken(input: { refreshToken: string }) {
    usedRefreshToken = input.refreshToken;
    return { accessToken: 'access-new', expiresAt: new Date(Date.now() + HOUR) };
  },
  renewWatch: () => Promise.resolve({ historyId: '900', expiration: new Date(Date.now() + 7 * 24 * HOUR) }),
  async fetchChanges(input: { accessToken: string }) {
    usedAccessToken = input.accessToken;
    return { messages: [], newHistoryId: '2', changesCount: 0 };
  },
};
const activities = createSyncActivities({
  resolve: (name: string) => (name === 'MailSyncGatewayInterface' ? gateway : {}),
} as unknown as DependencyContainer);

let mongod: MongoMemoryServer;

before(async () => {
  // Outside a worker there is no activity context, and only its heartbeat is used.
  mock.method(Context, 'current', () => ({ heartbeat() {} }));
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  process.env.TOKEN_ENCRYPTION_KEY = KEY_A;
  delete process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS;
  usedRefreshToken = usedAccessToken = undefined;
  await GmailAccount.deleteMany({});
});

const link = (refreshToken: string, extra = {}) =>
  GmailAccount.create({
    userId: USER, email: 'ana@example.com', refreshToken, workflowId: 'w', pubSubTopicName: 't', ...extra,
  });
const stored = () => GmailAccount.findOne({ userId: USER }).select('+refreshToken +currentAccessToken').lean();
const refresh = (refreshToken = 'from-workflow', forceRefresh = true) =>
  activities.checkAndRefreshToken({ userId: USER, refreshToken, forceRefresh });

test('a credential opens for its user only, and only when it is unchanged', () => {
  const sealed = encryptCredential(USER, 'secret');
  assert.doesNotMatch(sealed, /secret/);
  assert.notEqual(sealed, encryptCredential(USER, 'secret'));
  assert.equal(decryptCredential(USER, sealed), 'secret');
  assert.throws(() => decryptCredential('user-2', sealed));
  const flipped = sealed.slice(0, -1) + (sealed.endsWith('A') ? 'B' : 'A');
  assert.throws(() => decryptCredential(USER, flipped));
});

test('after a key change older credentials still open, and count as due for the new key', () => {
  const sealed = encryptCredential(USER, 'secret');
  process.env.TOKEN_ENCRYPTION_KEY = KEY_B;
  assert.throws(() => decryptCredential(USER, sealed), /No configured key/);
  process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = KEY_A;
  assert.equal(decryptCredential(USER, sealed), 'secret');
  assert.equal(needsEncryption(sealed), true);
  assert.equal(needsEncryption(encryptCredential(USER, 'secret')), false);
});

test('a key of the wrong size is refused at start', () => {
  process.env.TOKEN_ENCRYPTION_KEY = 'short';
  assert.throws(assertEncryptionKeys, /32 bytes/);
});

test('a mailbox linked before encryption keeps working and is stored encrypted at its next sync', async () => {
  await link('plain-refresh', { currentAccessToken: 'plain-access', accessTokenExpiresAt: new Date(Date.now() + HOUR) });

  const kept = await refresh('plain-refresh', false);
  assert.equal(decryptCredential(USER, kept.accessToken), 'plain-access');
  assert.equal(usedRefreshToken, undefined);
  const row = await stored();
  assert.doesNotMatch(JSON.stringify(row), /plain-/);
  assert.equal(decryptCredential(USER, row!.refreshToken), 'plain-refresh');

  await refresh('plain-refresh');
  assert.equal(usedRefreshToken, 'plain-refresh');
});

test('what a sync returns to its workflow is encrypted, and the next step can use it', async () => {
  await link(encryptCredential(USER, 'refresh-1'));
  const { accessToken } = await refresh();
  assert.doesNotMatch(accessToken, /access-new/);
  assert.equal(usedRefreshToken, 'refresh-1');
  await activities.fetchGmailChanges({ userId: USER, accessToken, startHistoryId: '1' });
  assert.equal(usedAccessToken, 'access-new');
});

test('linking again replaces the credential, and a restarted workflow does not bring the old one back', async () => {
  await link(encryptCredential(USER, 'relinked'));
  await activities.saveGmailAccount({
    userId: USER, email: 'ana@example.com', refreshToken: 'older', workflowId: 'w', pubSubTopicName: 't',
  });
  await refresh('older');
  assert.equal(usedRefreshToken, 'relinked');
});

test('a run that continues keeps the reading position, and does not reopen a mailbox linked elsewhere', async () => {
  await link(encryptCredential(USER, 'r'), { historyId: '50', isActive: false });
  await GmailAccount.create({ userId: 'user-2', email: 'ana@example.com', refreshToken: 'x', workflowId: 'w2', pubSubTopicName: 't' });
  const run = { userId: USER, email: 'ana@example.com', refreshToken: 'r', workflowId: 'w', pubSubTopicName: 't' };
  assert.deepEqual(await activities.saveGmailAccount(run), { historyId: '50' });
  assert.equal((await stored())?.isActive, false);
  assert.equal((await GmailAccount.findOne({ userId: 'user-2' }).lean())?.isActive, true);

  await activities.renewGmailWatch({ userId: USER, accessToken: encryptCredential(USER, 'a'), topicName: 't' });
  assert.equal((await stored())?.historyId, '50', 'what came after it has not been read yet');
});

test('a new mailbox is read from where its watch starts', async () => {
  await link(encryptCredential(USER, 'r'));
  await activities.renewGmailWatch({ userId: USER, accessToken: encryptCredential(USER, 'a'), topicName: 't' });
  assert.equal((await stored())?.historyId, '900');
});
