/** A workflow reads and labels only the mailbox of the user it runs for. */
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@temporalio/activity';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { mailboxOpener, type Mailbox } from '../../../infrastructure/external/email/gmail/mailbox';
import { encryptCredential } from '../../../infrastructure/security/credential-cipher';
import { GmailAccount } from '../../../models/gmail-account.model';
import { createGmailActivities } from '../gmail.activities';

let mongod: MongoMemoryServer;

before(async () => {
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  mock.method(Context, 'current', () => ({ heartbeat: () => {} }));
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(() => GmailAccount.deleteMany({}));

const message = (id: string, html: string) => ({
  id,
  threadId: `t-${id}`,
  historyId: '1',
  internalDate: String(Date.UTC(2026, 11, 5, 14)),
  snippet: 'snippet',
  payload: {
    headers: [{ name: 'From', value: 'Bank <alerts@bank.example>' }, { name: 'Subject', value: 'Compra' }],
    mimeType: 'multipart/mixed',
    parts: [{ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url') } }] }],
  },
});

test('each search opens the mailbox of its own user', async () => {
  const opened: string[] = [];
  const queries: string[] = [];
  const activities = createGmailActivities(async (userId) => {
    opened.push(userId);
    return {
      search: async (query) => (queries.push(query), [`${userId}-1`]),
      getMessage: async (id) => message(id, '<style>p{}</style><p>Compra&nbsp;por <b>RD$ 1,250.00</b></p>'),
      addLabel: async () => {},
    } satisfies Mailbox;
  });

  const [ana, luis] = await Promise.all([
    // Temporal delivers the date as text.
    activities.fetchEmails({ userId: 'ana', query: 'from:bank', afterDate: '2026-12-01T00:00:00.000Z' as unknown as Date }),
    activities.fetchEmails({ userId: 'luis', query: 'from:bank' }),
  ]);

  assert.deepEqual(opened.sort(), ['ana', 'luis']);
  assert.deepEqual([ana[0].id, luis[0].id], ['ana-1', 'luis-1']);
  assert.equal(ana[0].body, 'Compra por RD$ 1,250.00');
  assert.ok(queries.includes('from:bank after:2026-12-01'));
});

test('a user without a linked mailbox reads none, and the failure is not retried', async () => {
  await GmailAccount.collection.insertOne({ userId: 'other', email: 'o@example.com', refreshToken: 'x', isActive: true });
  const open = mailboxOpener({ clientId: 'id', clientSecret: 'secret' });

  await assert.rejects(open('ana'), { type: 'GmailAccountNotLinked', nonRetryable: true });
});

test('a mailbox opens with the credential of its own account', async () => {
  await GmailAccount.collection.insertMany([
    { userId: 'ana', workflowId: 'w-ana', email: 'a@example.com', refreshToken: encryptCredential('ana', 'token-ana'), isActive: true },
    { userId: 'luis', workflowId: 'w-luis', email: 'l@example.com', refreshToken: encryptCredential('luis', 'token-luis'), isActive: true },
  ]);
  const open = mailboxOpener({ clientId: 'id', clientSecret: 'secret' });

  const tokenOf = async (userId: string) =>
    // The credential each request would be signed with.
    ((await open(userId)) as any).gmail.context._options.auth.credentials.refresh_token;

  assert.deepEqual([await tokenOf('ana'), await tokenOf('luis')], ['token-ana', 'token-luis']);
});

test('failing to label a stored email does not fail it', async () => {
  const activities = createGmailActivities(async () => {
    throw new Error('Gmail is down');
  });
  await activities.markEmailAsProcessed('m1', 'ana');
});
