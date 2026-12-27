/**
 * Which messages a sync reads, from a position in the mailbox's history.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/infrastructure/external/email/gmail/__tests__/added-messages.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { gmail_v1 } from 'googleapis';
import { addedMessages } from '../added-messages';

const mailbox = (historyList: (query: { pageToken?: string }) => Promise<unknown>) =>
  ({
    users: {
      getProfile: () => Promise.resolve({ data: { historyId: '77' } }),
      history: { list: historyList },
      messages: { list: () => Promise.resolve({ data: { messages: [{ id: 'recent' }] } }) },
    },
  }) as unknown as gmail_v1.Gmail;
const fail = (status: number) => () => Promise.reject(Object.assign(new Error('google'), { status }));

test('every page of the history is read', async () => {
  const added = (id: string) => ({ history: [{ messagesAdded: [{ message: { id } }] }], historyId: '9' });
  const pages = mailbox(({ pageToken }) =>
    Promise.resolve({ data: pageToken ? added('m2') : { ...added('m1'), nextPageToken: 'p2' } }),
  );
  assert.deepEqual(await addedMessages(pages, '5'), { messageIds: new Set(['m1', 'm2']), newHistoryId: '9' });
});

test('when Google no longer has the position, recent messages are read and reading goes on from now', async () => {
  assert.deepEqual(await addedMessages(mailbox(fail(404)), '5'), { messageIds: new Set(['recent']), newHistoryId: '77' });
});

test('any other failure is thrown, so that the same position is read again', async () => {
  await assert.rejects(addedMessages(mailbox(fail(500)), '5'), /google/);
});
