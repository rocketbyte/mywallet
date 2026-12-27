/** The signals `gmailSubscriptionWorkflow` listens to. */
import { defineSignal } from '@temporalio/workflow';
import { GMAIL_SIGNALS } from '../shared/constants';
import type { ForceTokenRefreshSignal, IncomingWebhookSignal } from '../shared/types';

/**
 * Sent by the Pub/Sub webhook controller whenever a new Gmail notification
 * arrives. The signal is queued internally and processed in batch.
 */
export const incomingWebhookSignal = defineSignal<[IncomingWebhookSignal]>(
  GMAIL_SIGNALS.INCOMING_WEBHOOK
);

/**
 * Sent by the unlink endpoint. Causes the workflow to stop watching,
 * deactivate the account and exit cleanly.
 */
export const stopSyncSignal = defineSignal(GMAIL_SIGNALS.STOP_SYNC);

/**
 * Sent externally (Temporal UI, admin API, or re-auth flow) to force an
 * immediate token refresh, bypassing the proactive timer.
 * Use this after a user re-authorizes to immediately replace a revoked token.
 */
export const forceTokenRefreshSignal = defineSignal<[ForceTokenRefreshSignal]>(
  GMAIL_SIGNALS.FORCE_TOKEN_REFRESH
);
