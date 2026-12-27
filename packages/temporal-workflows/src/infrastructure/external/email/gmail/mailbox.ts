import { ApplicationFailure } from '@temporalio/common';
import { OAuth2Client } from 'google-auth-library';
import { google, gmail_v1 } from 'googleapis';
import { GmailAccount } from '../../../../models/gmail-account.model';
import { decryptCredential } from '../../../security/credential-cipher';

/** One user's mailbox. */
export interface Mailbox {
  search(query: string, maxResults: number): Promise<string[]>;
  getMessage(messageId: string): Promise<gmail_v1.Schema$Message>;
  addLabel(messageId: string, labelName: string): Promise<void>;
}

export type OpenMailbox = (userId: string) => Promise<Mailbox>;

/** Opens the mailbox the user linked. No credential is shared between users. */
export function mailboxOpener(app: { clientId: string; clientSecret: string }): OpenMailbox {
  return async (userId) => {
    const account = await GmailAccount.findOne({ userId, isActive: true }).select('+refreshToken').lean();
    if (!account) {
      throw ApplicationFailure.nonRetryable('No Gmail account is linked for this user', 'GmailAccountNotLinked');
    }
    const auth = new OAuth2Client(app.clientId, app.clientSecret);
    auth.setCredentials({ refresh_token: decryptCredential(userId, account.refreshToken) });
    return new GmailMailbox(google.gmail({ version: 'v1', auth }));
  };
}

class GmailMailbox implements Mailbox {
  constructor(private readonly gmail: gmail_v1.Gmail) {}

  async search(query: string, maxResults: number): Promise<string[]> {
    const { data } = await this.gmail.users.messages.list({ userId: 'me', q: query, maxResults });
    return (data.messages ?? []).map((message) => message.id!);
  }

  async getMessage(messageId: string): Promise<gmail_v1.Schema$Message> {
    const { data } = await this.gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
    return data;
  }

  async addLabel(messageId: string, labelName: string): Promise<void> {
    const { labels } = this.gmail.users;
    const existing = (await labels.list({ userId: 'me' })).data.labels?.find((l) => l.name === labelName);
    const label = existing ?? (await labels.create({ userId: 'me', requestBody: { name: labelName } })).data;
    await this.gmail.users.messages.modify({
      userId: 'me',
      id: messageId,
      requestBody: { addLabelIds: [label.id!] },
    });
  }
}
