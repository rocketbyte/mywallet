import type { Client } from '@temporalio/client';
import { google } from 'googleapis';
import { getTemporalClient } from '../../config/temporal-client';
import {
  GmailSubscriptionInput
} from '../../../../temporal-workflows/src/shared/types';
import {
  GMAIL_SUBSCRIPTION_WORKFLOW_PREFIX,
  GMAIL_SIGNALS,
  GMAIL_SYNC_TASK_QUEUE
} from '../../../../temporal-workflows/src/shared/constants';
import { GmailAccount } from '../../../../temporal-workflows/src/models/gmail-account.model';
import { encryptCredential } from '../../../../temporal-workflows/src/infrastructure/security/credential-cipher';
import { describeError, logger } from '../../utils/logger';
import { AccountNotFoundError } from '../errors';
import {
  AuthorizationContext,
  EmailProviderInterface,
  LinkAccountInput,
  LinkAccountResult,
  AccountStatus
} from '../types';

/**
 * True when a workflow signal failed because the target run no longer exists —
 * i.e. it already completed or was never found. For unlink this is benign: the
 * sync is already stopped. Matches the Temporal SDK's `WorkflowNotFoundError`
 * and the gRPC "workflow execution already completed" / NOT_FOUND messages.
 */
function isWorkflowGoneError(err: unknown): boolean {
  const name = (err as { name?: string })?.name ?? '';
  const message = (err as Error)?.message ?? '';
  return name === 'WorkflowNotFoundError' || /already completed|not found|NOT_FOUND/i.test(message);
}

const SYNC_FAILED = 'The last synchronization failed. If it does not recover, connect the mailbox again';

/**
 * Ends a sync at once. Asking it to stop would also stop Google's notifications, which
 * the next run of the same mailbox needs.
 */
async function endRun(client: Client, workflowId: string): Promise<void> {
  try {
    await client.workflow.getHandle(workflowId).terminate('The mailbox was linked again');
  } catch (error) {
    if (!isWorkflowGoneError(error)) throw error;
  }
}

/**
 * Gmail implementation of EmailProviderInterface.
 * Handles the full Gmail OAuth flow and Temporal workflow lifecycle.
 * Adding Outlook/Yahoo later means creating a parallel implementation
 * of EmailProviderInterface — no changes needed here.
 */
export class GmailProvider implements EmailProviderInterface {
  readonly type = 'gmail';

  /** One per use: a client keeps the credentials of the last user it worked for. */
  private newClient() {
    return new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      process.env.GMAIL_REDIRECT_URI,
    );
  }

  getAuthUrl({ email, state }: AuthorizationContext): string {
    return this.newClient().generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/userinfo.email'  // needed to fetch email address after token exchange
      ],
      prompt: 'consent',
      login_hint: email,
      state,
    });
  }

  /**
   * Exchanges an OAuth authorization code for credentials.
   * Returns the authenticated email address and the refresh token.
   */
  async exchangeCode(code: string): Promise<{ email: string; refreshToken: string }> {
    const client = this.newClient();
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);

    if (!tokens.refresh_token) {
      throw new Error(
        'No refresh token received — the user may need to revoke app access and re-authorize.'
      );
    }

    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const userInfo = await oauth2.userinfo.get();
    const email = userInfo.data.email;

    if (!email) {
      throw new Error('Could not retrieve email address from Google — ensure the userinfo.email scope is granted.');
    }

    return { email, refreshToken: tokens.refresh_token };
  }

  /**
   * Stores the account and starts its sync workflow, or tells the one that already
   * runs to use the new credential. The row is written first: the workflow reads the
   * credential from it. A run belongs to one mailbox, so another mailbox gets a new run.
   */
  async linkAccount(input: LinkAccountInput): Promise<LinkAccountResult> {
    const { userId, email } = input;
    const pubSubTopicName = input.pubSubTopicName ?? process.env.GMAIL_PUBSUB_TOPIC ?? '';

    if (!pubSubTopicName) {
      throw new Error('Pub/Sub topic name is required. Set GMAIL_PUBSUB_TOPIC env var or pass pubSubTopicName explicitly.');
    }

    const workflowId = `${GMAIL_SUBSCRIPTION_WORKFLOW_PREFIX}${userId}`;
    const refreshToken = encryptCredential(userId, input.refreshToken);
    const client = await getTemporalClient();
    const previous = await GmailAccount.findOne({ userId }).select('email').lean();
    const isOtherMailbox = previous !== null && previous.email.toLowerCase() !== email.toLowerCase();
    if (isOtherMailbox) await endRun(client, workflowId);

    await GmailAccount.findOneAndUpdate(
      { userId },
      {
        $set: { email, refreshToken, workflowId, pubSubTopicName, isActive: true, errorCount: 0 },
        $unset: {
          currentAccessToken: 1,
          accessTokenExpiresAt: 1,
          lastError: 1,
          // The reading position belongs to a mailbox.
          ...(isOtherMailbox && { historyId: 1, watchExpiration: 1 }),
        },
      },
      { upsert: true, runValidators: true },
    );

    // A mailbox feeds one wallet: the last one it was linked to.
    const others = await GmailAccount.find({ email, userId: { $ne: userId }, isActive: true }).select('workflowId').lean();
    for (const other of others) {
      await endRun(client, other.workflowId);
      await GmailAccount.updateOne({ _id: other._id }, { $set: { isActive: false } });
    }

    const workflowArgs: GmailSubscriptionInput = {
      userId,
      email,
      refreshToken,
      pubSubTopicName,
      workflowId
    };
    await client.workflow.signalWithStart('gmailSubscriptionWorkflow', {
      signal: GMAIL_SIGNALS.FORCE_TOKEN_REFRESH,
      signalArgs: [{ reason: 'account_linked' }],
      workflowId,
      taskQueue: GMAIL_SYNC_TASK_QUEUE,
      args: [workflowArgs]
    });

    logger.info('GmailProvider: started Gmail sync workflow', { userId, workflowId });

    return { userId, workflowId };
  }

  /**
   * Disconnects a Gmail account: stops the sync workflow and marks the account
   * inactive.
   *
   * The account's `isActive` flag is the authoritative gate — the webhook
   * handler only signals accounts that are `isActive: true` — so we set it false
   * here regardless of the workflow's state. The stopSync signal is best-effort:
   * if the workflow has already finished, signaling throws "workflow execution
   * already completed" / NotFound, which simply means the sync is already
   * stopped, so we swallow that and proceed. Any other signal failure (e.g.
   * Temporal unreachable) may leave a *live* workflow still reading, so it is
   * re-thrown for the caller to retry rather than falsely reporting success.
   */
  async unlinkAccount(userId: string): Promise<void> {
    const account = await GmailAccount.findOne({ userId });

    if (!account) throw new AccountNotFoundError();

    const client = await getTemporalClient();
    try {
      const handle = client.workflow.getHandle(account.workflowId);
      await handle.signal(GMAIL_SIGNALS.STOP_SYNC);
      logger.info('GmailProvider: sent stopSync signal', {
        userId,
        workflowId: account.workflowId
      });
    } catch (err) {
      if (!isWorkflowGoneError(err)) throw err;
      logger.warn('GmailProvider: stopSync target already finished — deactivating account', {
        userId,
        workflowId: account.workflowId
      });
    }

    if (account.isActive) {
      account.isActive = false;
      await account.save();
      logger.info('GmailProvider: marked account inactive', { userId });
    }
  }

  /**
   * Returns the current sync status by combining the MongoDB account record
   * with the live Temporal workflow status. Returns `null` when no account
   * is linked — callers map this to their preferred response shape.
   */
  async getAccountStatus(userId: string): Promise<AccountStatus | null> {
    const account = await GmailAccount.findOne({ userId }).lean();

    if (!account) return null;

    const client = await getTemporalClient();
    let workflowStatus = 'unknown';
    try {
      const handle = client.workflow.getHandle(account.workflowId);
      const description = await handle.describe();
      workflowStatus = description.status.name;
    } catch (err) {
      logger.warn('GmailProvider: could not fetch workflow status', {
        userId,
        error: describeError(err)
      });
    }

    return {
      userId: account.userId,
      email: account.email,
      isActive: account.isActive,
      workflowId: account.workflowId,
      workflowStatus,
      watchExpiration: account.watchExpiration,
      lastSyncAt: account.lastSyncAt,
      totalEmailsSynced: account.totalEmailsSynced,
      // The stored text is another service's; the details are in the logs.
      lastError: account.lastError ? SYNC_FAILED : undefined,
      errorCount: account.errorCount
    };
  }
}
