/**
 * What linking a mailbox does to the runs that read it. Temporal is replaced.
 * Requirement: openspec email-ingestion-gmail, "Linking belongs to the user who started it".
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/providers/gmail/__tests__/gmail.provider.test.ts
 */
import '../../../__tests__/support/test-env';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Connection, WorkflowClient } from '@temporalio/client';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { GmailAccount } from '../../../../../temporal-workflows/src/models';
import { GmailProvider } from '../gmail.provider';

const provider = new GmailProvider();
let mongod: MongoMemoryServer;
/** What was asked of Temporal, in order. */
let asked: string[];

before(async () => {
  mock.method(Connection, 'connect', () => Promise.resolve({}));
  mock.method(WorkflowClient.prototype, 'signalWithStart', (_type: unknown, options: { workflowId: string; args: [{ email: string }] }) => {
    asked.push(`start ${options.workflowId} ${options.args[0].email}`);
    return Promise.resolve({});
  });
  mock.method(WorkflowClient.prototype, 'getHandle', (workflowId: string) => ({
    terminate: () => Promise.resolve(asked.push(`end ${workflowId}`)),
    describe: () => Promise.resolve({ status: { name: 'RUNNING' } }),
  }));
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
after(async () => {
  mock.restoreAll();
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  await GmailAccount.deleteMany({});
  asked = [];
});

const link = (userId: string, email: string) => provider.linkAccount({ userId, email, refreshToken: 'r', pubSubTopicName: 't' });
const account = (userId: string) => GmailAccount.findOne({ userId }).lean();

test('linking the same mailbox again goes on from where it was read', async () => {
  const { workflowId } = await link('ana', 'a@x.com');
  await GmailAccount.updateOne({ userId: 'ana' }, { $set: { historyId: '50' } });
  await link('ana', 'a@x.com');
  assert.deepEqual(asked, [`start ${workflowId} a@x.com`, `start ${workflowId} a@x.com`]);
  assert.equal((await account('ana'))?.historyId, '50');
});

test('linking another mailbox ends the run of the first and starts one for the second', async () => {
  const { workflowId } = await link('ana', 'a@x.com');
  await GmailAccount.updateOne({ userId: 'ana' }, { $set: { historyId: '50' } });
  await link('ana', 'b@x.com');
  assert.deepEqual(asked.slice(1), [`end ${workflowId}`, `start ${workflowId} b@x.com`]);
  const row = await account('ana');
  assert.equal(row?.email, 'b@x.com');
  assert.equal(row?.historyId, undefined, 'the position belonged to the first mailbox');
});

test('a mailbox feeds only the last wallet it was linked to', async () => {
  const { workflowId } = await link('ana', 'a@x.com');
  await link('ben', 'a@x.com');
  assert.ok(asked.includes(`end ${workflowId}`));
  assert.equal((await account('ana'))?.isActive, false);
  assert.equal((await account('ben'))?.isActive, true);
});

test('the status of a failed sync does not show the text of another service', async () => {
  await link('ana', 'a@x.com');
  await GmailAccount.updateOne({ userId: 'ana' }, { $set: { lastError: 'connect ECONNREFUSED 10.0.0.7' } });
  const status = await provider.getAccountStatus('ana');
  assert.match(status!.lastError!, /synchronization failed/);
});
