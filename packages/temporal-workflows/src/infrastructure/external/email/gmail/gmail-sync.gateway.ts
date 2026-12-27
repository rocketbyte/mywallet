import { google } from 'googleapis';
import { OAuth2Client, type Credentials } from 'google-auth-library';
import { injectable, inject } from 'tsyringe';
import { MailSyncGatewayInterface } from '../../../../application/interfaces/gateways/mail-sync-gateway.interface';
import { addedMessages } from './added-messages';
import { parseGmailMessage } from './gmail-message';
import {
  FetchGmailChangesInput,
  FetchGmailChangesOutput,
  RefreshGmailTokenInput,
  RefreshGmailTokenOutput,
  RenewGmailWatchInput,
  RenewGmailWatchOutput,
  GmailMessage
} from '../../../../shared/types';

/**
 * Gmail Sync Gateway (Layer 3 & 4)
 * Implements MailSyncGatewayInterface for Gmail specifically.
 */
@injectable()
export class GmailSyncGateway implements MailSyncGatewayInterface {
  constructor(
    @inject('OAuth2Client') private oauth2Client: OAuth2Client
  ) {}

  /**
   * A client of its own for each call. Several mailboxes are synced at the same time,
   * and a shared client would send one user's request with another user's credential.
   */
  private clientWith(credentials: Credentials): OAuth2Client {
    const { _clientId, _clientSecret } = this.oauth2Client;
    const client = new OAuth2Client(_clientId, _clientSecret);
    client.setCredentials(credentials);
    return client;
  }

  async refreshAccessToken(input: RefreshGmailTokenInput): Promise<RefreshGmailTokenOutput> {
    const client = this.clientWith({ refresh_token: input.refreshToken });

    const { credentials } = await client.refreshAccessToken();

    if (!credentials.access_token) {
      throw new Error('Failed to refresh access token');
    }

    const expiresAt = new Date(credentials.expiry_date || Date.now() + 3600 * 1000);

    return {
      accessToken: credentials.access_token,
      expiresAt
    };
  }

  async renewWatch(input: RenewGmailWatchInput): Promise<RenewGmailWatchOutput> {

    const gmail = google.gmail({
      version: 'v1',
      auth: this.clientWith({ access_token: input.accessToken })
    });

    const response = await gmail.users.watch({
      userId: 'me',
      requestBody: {
        topicName: input.topicName,
        labelIds: ['INBOX']
      }
    });

    if (!response.data.historyId || !response.data.expiration) {
      throw new Error('Invalid watch response from Gmail API');
    }

    return {
      historyId: response.data.historyId,
      expiration: new Date(parseInt(response.data.expiration))
    };
  }

  async stopWatch(accessToken: string): Promise<void> {

    const gmail = google.gmail({
      version: 'v1',
      auth: this.clientWith({ access_token: accessToken })
    });

    await gmail.users.stop({ userId: 'me' });
  }

  async fetchChanges(input: FetchGmailChangesInput): Promise<FetchGmailChangesOutput> {
    const gmail = google.gmail({
      version: 'v1',
      auth: this.clientWith({ access_token: input.accessToken })
    });

    const { messageIds, newHistoryId } = await addedMessages(gmail, input.startHistoryId);

    const messages: GmailMessage[] = [];
    for (const id of messageIds) {
      try {
        const { data } = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
        messages.push(parseGmailMessage(data));
      } catch (error) {
        // Deleted before it was read. Any other failure is thrown: moving past it
        // would lose the email, and the activity is retried from the same point.
        if ((error as { status?: number }).status !== 404) throw error;
      }
    }

    return { messages, newHistoryId, changesCount: messages.length };
  }
}
