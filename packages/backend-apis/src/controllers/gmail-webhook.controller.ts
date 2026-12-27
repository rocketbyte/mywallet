import type { Request, Response } from 'express';
import type { z } from 'zod';
import { getTemporalClient } from '../config/temporal-client';
import { getDataOwnerId, getUserId } from '../auth';
import { AccountNotFoundError, type EmailProviderInterface } from '../providers';
import type { LinkGmailSchema, PubSubMessageSchema } from '../types/gmail.types';
import { GmailNotificationSchema } from '../types/gmail.types';
import { logger } from '../utils/logger';
import type { GmailSubscriptionInput, IncomingWebhookSignal } from '../../../temporal-workflows/src/shared/types';
import { GMAIL_SIGNALS, GMAIL_SYNC_TASK_QUEUE } from '../../../temporal-workflows/src/shared/constants';
import { GmailAccount } from '../../../temporal-workflows/src/models/gmail-account.model';
import {
  encryptCredential,
  decryptCredential,
} from '../../../temporal-workflows/src/infrastructure/security/credential-cipher';

/**
 * Handles Gmail-specific operations:
 * - Pub/Sub webhook processing (Gmail-specific format — stays here)
 * - Account link / unlink / status delegated to EmailProviderInterface
 *   so the same pattern works for Outlook/Yahoo in the future.
 */
export class GmailWebhookController {
  constructor(private readonly provider: EmailProviderInterface) {}

  async handleWebhook(
    req: Request,
    res: Response,
    { body: { message } }: { body: z.output<typeof PubSubMessageSchema> },
  ) {
    // Anything but a Gmail notification is acknowledged with 200, so Pub/Sub does not
    // send it again: there is nothing to process.
    const ignore = (reason: string) => {
      logger.warn('Ignored a Pub/Sub message', { requestId: req.requestId, reason });
      res.json({ status: 'ignored', reason });
    };

    let data: unknown;
    try {
      data = JSON.parse(Buffer.from(message.data, 'base64').toString('utf-8'));
    } catch {
      return ignore('invalid_payload');
    }
    const notification = GmailNotificationSchema.safeParse(data);
    if (!notification.success) return ignore('not_gmail_notification');
    const { emailAddress, historyId } = notification.data;

    const account = await GmailAccount.findOne({
      email: { $in: [emailAddress, emailAddress.toLowerCase()] },
      isActive: true,
    })
      .select('+refreshToken')
      .lean();
    if (!account) return ignore('account_not_found');

    const { userId, email, workflowId, pubSubTopicName } = account;
    const publishedAt = new Date(message.publishTime ?? Date.now());
    const signal: IncomingWebhookSignal = {
      emailAddress,
      historyId,
      timestamp: Number.isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
    };
    const input: GmailSubscriptionInput = {
      userId,
      email,
      // The workflow's input stays in Temporal's history, so it is encrypted there too.
      refreshToken: encryptCredential(userId, decryptCredential(userId, account.refreshToken)),
      pubSubTopicName,
      workflowId,
    };

    const client = await getTemporalClient();
    await client.workflow.signalWithStart('gmailSubscriptionWorkflow', {
      signal: GMAIL_SIGNALS.INCOMING_WEBHOOK,
      signalArgs: [signal],
      workflowId,
      taskQueue: GMAIL_SYNC_TASK_QUEUE,
      args: [input],
    });
    res.json({ status: 'processed', workflowId });
  }

  async linkAccount(_req: Request, res: Response, { body }: { body: z.output<typeof LinkGmailSchema> }) {
    const { userId, workflowId } = await this.provider.linkAccount(body);
    res.status(201).json({
      status: 'linked',
      userId,
      workflowId,
      message: 'Gmail account linked successfully',
    });
  }

  async unlinkAccount(_req: Request, res: Response, { params }: { params: { userId: string } }) {
    await this.provider.unlinkAccount(params.userId);
    res.json({
      status: 'unlinked',
      userId: params.userId,
      message: 'Gmail account unlinked successfully',
    });
  }

  /**
   * Self-service disconnect — the authenticated user severs *their own* Gmail
   * link, stopping the sync workflow. The target id comes from `getUserId`
   * (the real caller), NOT `getDataOwnerId`: a read-only member acting inside a
   * shared wallet must never be able to unlink the wallet owner's account.
   * Idempotent-ish: a missing account is reported as 404, which the client
   * treats as already-disconnected.
   */
  async unlinkMe(req: Request, res: Response) {
    await this.provider.unlinkAccount(getUserId(req));
    res.json({ status: 'unlinked', message: 'Gmail account disconnected successfully' });
  }

  async getStatus(_req: Request, res: Response, { params }: { params: { userId: string } }) {
    const status = await this.provider.getAccountStatus(params.userId);
    if (!status) throw new AccountNotFoundError();
    res.json(status);
  }

  /**
   * Authed-user variant — derives userId from the bearer token so callers
   * can't impersonate another user by guessing an id. Returns 200 with
   * `linked: false` when no account exists; not-yet-linked is a normal
   * state for a fresh user, not an error worth a 404.
   */
  async getMyStatus(req: Request, res: Response) {
    const status = await this.provider.getAccountStatus(getDataOwnerId(req));
    res.json(status ? { linked: true, ...status } : { linked: false });
  }
}
