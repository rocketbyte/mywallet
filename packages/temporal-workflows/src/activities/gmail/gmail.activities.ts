import { Context } from '@temporalio/activity';
import { parseGmailMessage } from '../../infrastructure/external/email/gmail/gmail-message';
import type { OpenMailbox } from '../../infrastructure/external/email/gmail/mailbox';
import { describeError } from '../../shared/describe-error';
import { FetchEmailsInput, Email } from '../../shared/types';

const PROCESSED_LABEL = 'WALLET_PROCESSED';

/** Activities on the mailbox of the user a workflow runs for. */
export const createGmailActivities = (openMailbox: OpenMailbox) => ({
  async fetchEmails(input: FetchEmailsInput): Promise<Email[]> {
    const { userId, query, maxResults = 50, afterDate } = input;
    // Temporal delivers dates as text.
    const after = afterDate ? ` after:${new Date(afterDate).toISOString().slice(0, 10)}` : '';

    const mailbox = await openMailbox(userId);
    const emails: Email[] = [];
    for (const id of await mailbox.search(query + after, maxResults)) {
      Context.current().heartbeat();
      const message = parseGmailMessage(await mailbox.getMessage(id));
      emails.push({
        id: message.id,
        threadId: message.threadId,
        from: message.from,
        subject: message.subject,
        date: new Date(Number(message.internalDate)),
        body: message.body,
        snippet: message.snippet,
      });
    }
    console.log(`Fetched ${emails.length} emails`);
    return emails;
  },

  /**
   * Labels the email in the user's mailbox. The label is only a hint for the user, so
   * failing to set it never fails an email that is already stored.
   */
  async markEmailAsProcessed(emailId: string, userId?: string): Promise<void> {
    if (!userId) return; // scheduled by a version that did not say whose email it is
    try {
      const mailbox = await openMailbox(userId);
      await mailbox.addLabel(emailId, PROCESSED_LABEL);
    } catch (error) {
      console.warn('Could not label a processed email', { emailId, error: describeError(error) });
    }
  },
});

export type GmailActivities = ReturnType<typeof createGmailActivities>;
