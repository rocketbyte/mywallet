import type { gmail_v1 } from 'googleapis';

/** Google keeps about a week of history; a mailbox not read for longer is searched. */
const LOST_HISTORY_QUERY = 'newer_than:30d';
const LOST_HISTORY_MAX_MESSAGES = 200;

/** The messages added since a position, and the position to read from next time. */
export async function addedMessages(gmail: gmail_v1.Gmail, startHistoryId: string) {
  const messageIds = new Set<string>();
  let newHistoryId = startHistoryId;
  let pageToken: string | undefined;
  try {
    do {
      const { data } = await gmail.users.history.list({
        userId: 'me',
        startHistoryId,
        historyTypes: ['messageAdded'],
        pageToken
      });
      for (const record of data.history ?? []) {
        for (const { message } of record.messagesAdded ?? []) {
          if (message?.id) messageIds.add(message.id);
        }
      }
      newHistoryId = data.historyId ?? newHistoryId;
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return { messageIds, newHistoryId };
  } catch (error) {
    if ((error as { status?: number }).status !== 404) throw error;
  }

  // The position is older than what Google keeps, and always will be. Read the recent
  // messages instead: those already stored are recognized by their id.
  const { data: profile } = await gmail.users.getProfile({ userId: 'me' });
  const { data } = await gmail.users.messages.list({
    userId: 'me',
    q: LOST_HISTORY_QUERY,
    labelIds: ['INBOX'],
    maxResults: LOST_HISTORY_MAX_MESSAGES
  });
  return {
    messageIds: new Set((data.messages ?? []).flatMap(({ id }) => (id ? [id] : []))),
    newHistoryId: profile.historyId ?? startHistoryId
  };
}
