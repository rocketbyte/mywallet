/**
 * Sync Activities (Layer 3 - Interface Adapters / Controllers)
 * Handle Mail sync operations (token refresh, watch renewal, etc.)
 */
import { Context } from '@temporalio/activity';
import { DependencyContainer } from 'tsyringe';

// Application Interfaces
import { MailSyncGatewayInterface } from '../../../application/interfaces/gateways/mail-sync-gateway.interface';

// Domain Models (Mongoose)
import type { UpdateQuery } from 'mongoose';
import { GmailAccount, type GmailAccountInterface } from '../../../models/gmail-account.model';
import { Email } from '../../../models/email.model';

// Shared Types
import {
  RefreshGmailTokenOutput,
  RefreshGmailTokenWithContextInput,
  RenewGmailWatchInput,
  RenewGmailWatchOutput,
  FetchGmailChangesInput,
  FetchGmailChangesOutput,
  SaveGmailAccountInput,
  SaveGmailAccountOutput,
  UpdateGmailAccountInput,
  DeactivateGmailAccountInput
} from '../../../shared/types';
import { TOKEN_REFRESH_CONFIG } from '../../../shared/constants';
import { describeError } from '../../../shared/describe-error';
import {
  decryptCredential,
  encryptCredential,
  needsEncryption,
} from '../../security/credential-cipher';

/**
 * Stores under the key in use any credential of the account that is not: one saved
 * before encryption existed, or under a key that has been replaced.
 */
async function encryptStoredCredentials(userId: string): Promise<void> {
  const account = await GmailAccount.findOne({ userId }).select('+refreshToken +currentAccessToken').lean();
  if (!account) return;
  for (const field of ['refreshToken', 'currentAccessToken'] as const) {
    const stored = account[field];
    if (!stored || !needsEncryption(stored)) continue;
    // Matching on the old value keeps a credential that was replaced meanwhile.
    await GmailAccount.updateOne(
      { userId, [field]: stored },
      { $set: { [field]: encryptCredential(userId, decryptCredential(userId, stored)) } },
    );
  }
}

/** The account's own credential wins: linking again replaces it while the workflow runs. */
async function currentRefreshToken(userId: string, fromWorkflow: string): Promise<string> {
  const account = await GmailAccount.findOne({ userId }).select('+refreshToken').lean();
  return decryptCredential(userId, account?.refreshToken ?? fromWorkflow);
}

/**
 * Create Sync Activities using DI Container
 *
 * @param container - DI Container
 */
export function createSyncActivities(container: DependencyContainer) {
  const mailSyncGateway = container.resolve<MailSyncGatewayInterface>('MailSyncGatewayInterface');

  return {
    /**
     * Proactively check if the current access token needs refreshing and,
     * if so, fetch a new one from Google.
     *
     * This is the primary token management activity used by the subscription
     * workflow. It:
     *  - Skips the OAuth call when the token still has adequate time remaining
     *    (unless `forceRefresh` is set, e.g. after a forceTokenRefresh signal).
     *  - Reads the refresh token from the account, so linking the mailbox again takes
     *    effect without restarting the workflow.
     *  - Returns the access token encrypted: the result stays in workflow history.
     *  - Always persists the updated token and expiry to MongoDB so worker
     *    restarts can resume without re-authenticating.
     *  - Propagates `invalid_grant` and similar revocation errors verbatim so
     *    the workflow can detect them as non-retryable and deactivate the account.
     *
     * @throws {Error} With message containing a TOKEN_REFRESH_CONFIG.REVOCATION_ERROR_TYPES
     *   string when the refresh token has been permanently revoked.
     */
    async checkAndRefreshToken(
      input: RefreshGmailTokenWithContextInput
    ): Promise<RefreshGmailTokenOutput> {
      Context.current().heartbeat({ userId: input.userId });
      await encryptStoredCredentials(input.userId);

      if (!input.forceRefresh) {
        // Check if existing token is still valid with enough buffer
        const account = await GmailAccount.findOne({ userId: input.userId })
          .select('+currentAccessToken accessTokenExpiresAt');

        if (account?.accessTokenExpiresAt && account.currentAccessToken) {
          const minutesRemaining =
            (account.accessTokenExpiresAt.getTime() - Date.now()) / 60_000;

          if (minutesRemaining > TOKEN_REFRESH_CONFIG.REFRESH_BEFORE_EXPIRY_MINUTES) {
            console.log(
              `[Activity] Token still valid for ${minutesRemaining.toFixed(1)} min, skipping refresh`,
              { userId: input.userId }
            );
            return {
              accessToken: account.currentAccessToken,
              expiresAt: account.accessTokenExpiresAt
            };
          }
        }
      }

      console.log(
        `[Activity] Refreshing token for user: ${input.userId}`,
        { forced: !!input.forceRefresh }
      );

      // Call the OAuth endpoint — let revocation errors propagate naturally
      const result = await mailSyncGateway.refreshAccessToken({
        userId: input.userId,
        refreshToken: await currentRefreshToken(input.userId, input.refreshToken)
      });
      const accessToken = encryptCredential(input.userId, result.accessToken);

      // Persist fresh token and clear any previous errors
      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          currentAccessToken: accessToken,
          accessTokenExpiresAt: result.expiresAt,
          lastError: null
        }
      );

      console.log(
        `[Activity] Token refreshed, expires at ${result.expiresAt.toISOString()}`,
        { userId: input.userId }
      );

      return { ...result, accessToken };
    },

    /**
     * Mark a Gmail account as inactive due to a permanently revoked token.
     *
     * Called by the workflow when `checkAndRefreshToken` throws an
     * `invalid_grant` error (or equivalent). Sets `isActive: false` and
     * records the revocation reason in `lastError` so the user can be
     * notified out-of-band (e.g. via a push notification or email).
     */
    async updateGmailAccountTokenRevoked(
      input: { userId: string; reason: string }
    ): Promise<void> {
      Context.current().heartbeat({ userId: input.userId });
      console.error(
        `[Activity] Token revoked for user ${input.userId}: ${input.reason}`
      );

      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          isActive: false,
          lastError: `token_revoked: ${input.reason}`,
          // Reset watch so a re-link flow must call gmail.users.watch again
          watchExpiration: null
        }
      );
    },

    /**
     * Renew Gmail Watch Subscription
     */
    async renewGmailWatch(input: RenewGmailWatchInput): Promise<RenewGmailWatchOutput> {
      Context.current().heartbeat({ userId: input.userId });
      console.log(`[Activity] Renewing Gmail watch for user: ${input.userId}`);

      const result = await mailSyncGateway.renewWatch({
        userId: input.userId,
        accessToken: decryptCredential(input.userId, input.accessToken),
        topicName: input.topicName
      });

      // Update in database
      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          watchExpiration: result.expiration,
          lastError: null,
          errorCount: 0
        }
      );
      // Where reading starts for a new mailbox. An older position stays: the changes
      // since then have not been read.
      await GmailAccount.updateOne(
        { userId: input.userId, historyId: null },
        { $set: { historyId: result.historyId } }
      );

      return result;
    },

    /**
     * Fetch Gmail Changes via History API
     */
    async fetchGmailChanges(input: FetchGmailChangesInput): Promise<FetchGmailChangesOutput> {
      Context.current().heartbeat({ userId: input.userId, historyId: input.startHistoryId });
      console.log(`[Activity] Fetching changes for user: ${input.userId}`);

      const result = await mailSyncGateway.fetchChanges({
        userId: input.userId,
        accessToken: decryptCredential(input.userId, input.accessToken),
        startHistoryId: input.startHistoryId
      });

      // Save new messages to database with userId for tenant isolation
      for (const message of result.messages) {
        Context.current().heartbeat();
        await Email.updateOne(
          { userId: input.userId, emailId: message.id },
          {
            // Only on insert: a retry must not reopen an email already processed.
            $setOnInsert: {
              threadId: message.threadId,
              from: message.from,
              to: message.to,
              subject: message.subject,
              date: new Date(Number(message.internalDate)),
              body: message.body,
              snippet: message.snippet,
              fetchedAt: new Date(),
              fetchedBy: `gmail-sync-${input.userId}`,
              isProcessed: false
            }
          },
          { upsert: true }
        );
      }

      // Update account with new history ID
      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          historyId: result.newHistoryId,
          lastSyncAt: new Date(),
          $inc: { totalEmailsSynced: result.messages.length }
        }
      );

      // The workflow needs only the ids; email text stays out of its history.
      return {
        ...result,
        messages: result.messages.map((message) => ({
          ...message, from: '', to: '', subject: '', snippet: '', body: ''
        }))
      };
    },

    /**
     * Save Gmail Account
     */
    async saveGmailAccount(input: SaveGmailAccountInput): Promise<SaveGmailAccountOutput> {
      Context.current().heartbeat({ userId: input.userId });

      const account = await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          $set: {
            email: input.email,
            workflowId: input.workflowId,
            pubSubTopicName: input.pubSubTopicName
          },
          // Linking writes these first. A run that continues must not bring an older
          // credential back, nor reopen a mailbox that someone else linked since.
          $setOnInsert: {
            isActive: true,
            refreshToken: encryptCredential(
              input.userId,
              decryptCredential(input.userId, input.refreshToken)
            )
          }
        },
        { upsert: true, returnDocument: 'after' }
      );

      console.log(`[Activity] Saved Gmail account for user: ${input.userId}`);
      return { historyId: account?.historyId };
    },

    /**
     * Update Gmail Account
     */
    async updateGmailAccount(input: UpdateGmailAccountInput): Promise<void> {
      Context.current().heartbeat({ userId: input.userId });

      const updateFields: Partial<GmailAccountInterface> = {};
      const operation: UpdateQuery<GmailAccountInterface> = { $set: updateFields };

      if (input.accessToken) {
        updateFields.currentAccessToken = encryptCredential(
          input.userId,
          decryptCredential(input.userId, input.accessToken)
        );
      }
      if (input.accessTokenExpiresAt) updateFields.accessTokenExpiresAt = input.accessTokenExpiresAt;
      if (input.watchExpiration) updateFields.watchExpiration = input.watchExpiration;
      if (input.historyId) updateFields.historyId = input.historyId;
      if (input.lastSyncAt) updateFields.lastSyncAt = input.lastSyncAt;
      if (input.lastError !== undefined) updateFields.lastError = input.lastError;
      if (input.errorCount !== undefined) updateFields.errorCount = input.errorCount;
      if (input.totalEmailsSynced !== undefined) {
        operation.$inc = { totalEmailsSynced: input.totalEmailsSynced };
      }

      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        operation
      );

      console.log(`[Activity] Updated Gmail account for user: ${input.userId}`);
    },

    /**
     * Deactivate Gmail Account
     */
    async deactivateGmailAccount(input: DeactivateGmailAccountInput): Promise<void> {
      Context.current().heartbeat({ userId: input.userId });

      const account = await GmailAccount.findOne({ userId: input.userId })
        .select('+currentAccessToken');

      if (account && account.currentAccessToken) {
        try {
          await mailSyncGateway.stopWatch(decryptCredential(input.userId, account.currentAccessToken));
        } catch (error) {
          console.error('Failed to stop watch:', describeError(error));
        }
      }

      await GmailAccount.findOneAndUpdate(
        { userId: input.userId },
        {
          isActive: false,
          watchExpiration: null
        }
      );

      console.log(`[Activity] Deactivated Gmail account for user: ${input.userId}`);
    }
  };
}

export type SyncActivities = ReturnType<typeof createSyncActivities>;
