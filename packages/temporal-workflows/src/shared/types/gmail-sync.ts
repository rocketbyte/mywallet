/** The Gmail subscription workflow and its activities. */

export interface GmailSubscriptionInput {
  userId: string;
  email: string;
  refreshToken: string;
  pubSubTopicName: string;
  workflowId: string;
}

export interface GmailSubscriptionResult {
  userId: string;
  workflowId: string;
  status: 'active' | 'stopped' | 'error';
  message: string;
}

export interface RefreshGmailTokenInput {
  userId: string;
  refreshToken: string;
}

export interface RefreshGmailTokenOutput {
  accessToken: string;
  expiresAt: Date;
}

/**
 * Extended input for the proactive token refresh activity.
 * Supports an optional `forceRefresh` flag to bypass the expiry check
 * and always fetch a new token (e.g. after receiving a forceTokenRefresh signal).
 */
export interface RefreshGmailTokenWithContextInput {
  userId: string;
  refreshToken: string;
  /** If true, skip the expiry check and always call the OAuth endpoint. */
  forceRefresh?: boolean;
}

/**
 * Payload for the `forceTokenRefresh` signal.
 * Allows external callers (Temporal UI, admin endpoints) to trigger
 * an immediate token refresh, for example after the user re-authorizes.
 */
export interface ForceTokenRefreshSignal {
  /** Human-readable reason for the forced refresh, used in logs. */
  reason: string;
}

export interface RenewGmailWatchInput {
  userId: string;
  accessToken: string;
  topicName: string;
}

export interface RenewGmailWatchOutput {
  historyId: string;
  expiration: Date;
}

export interface FetchGmailChangesInput {
  userId: string;
  accessToken: string;
  startHistoryId: string;
}

export interface GmailMessage {
  id: string;
  threadId: string;
  historyId: string;
  internalDate: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  labels: string[];
}

export interface FetchGmailChangesOutput {
  messages: GmailMessage[];
  newHistoryId: string;
  changesCount: number;
}

export interface SaveGmailAccountInput {
  userId: string;
  email: string;
  refreshToken: string;
  workflowId: string;
  pubSubTopicName: string;
}

export interface SaveGmailAccountOutput {
  /** How far this mailbox has been read; undefined for a new one. */
  historyId?: string;
}

export interface UpdateGmailAccountInput {
  userId: string;
  accessToken?: string;
  accessTokenExpiresAt?: Date;
  watchExpiration?: Date;
  historyId?: string;
  lastSyncAt?: Date;
  totalEmailsSynced?: number;
  lastError?: string;
  errorCount?: number;
}

export interface DeactivateGmailAccountInput {
  userId: string;
}

export interface IncomingWebhookSignal {
  emailAddress: string;
  historyId: string;
  timestamp: Date;
}
