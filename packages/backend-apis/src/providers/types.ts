export type EmailProviderType = 'gmail' | 'outlook';

export interface AuthorizationContext {
  email: string;
  /** Returned unchanged by the provider; proves who started the link. */
  state: string;
}

export interface AuthState {
  userId: string;
  email: string;
  provider: EmailProviderType;
  /** Single-use code. The other fields are only trusted when they match its request. */
  nonce: string;
}

export interface LinkAccountInput {
  userId: string;
  email: string;
  refreshToken: string;
  pubSubTopicName?: string;
}

export interface LinkAccountResult {
  userId: string;
  workflowId: string;
}

export interface AccountStatus {
  userId: string;
  email: string;
  isActive: boolean;
  workflowId: string;
  workflowStatus: string;
  watchExpiration?: Date;
  lastSyncAt?: Date;
  totalEmailsSynced: number;
  lastError?: string;
  errorCount: number;
}

/**
 * Contract every email provider must fulfill. Add a new provider by
 * implementing this interface and registering an instance in the
 * EmailProviderRegistry — no other call sites need to change.
 */
export interface EmailProviderInterface {
  readonly type: EmailProviderType;

  /**
   * Returns the OAuth authorization URL, with `state` in it.
   */
  getAuthUrl(ctx: AuthorizationContext): string;

  /**
   * Exchanges the authorization code for credentials and returns the
   * authenticated email + refresh token.
   */
  exchangeCode(code: string): Promise<{ email: string; refreshToken: string }>;

  /** Stores the credential, encrypted, and starts the sync of the user's mailbox. */
  linkAccount(input: LinkAccountInput): Promise<LinkAccountResult>;

  /** Stops the sync workflow and marks the account inactive. */
  unlinkAccount(userId: string): Promise<void>;

  /**
   * Returns the current sync status for a linked account, or `null` when
   * the user has no account linked. Callers decide how to map the null
   * case (e.g. `{ linked: false }` for /me, 404 for lookups by id).
   */
  getAccountStatus(userId: string): Promise<AccountStatus | null>;
}
