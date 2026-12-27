import type { CardRole } from '../../../models/transaction.model';

export interface TransactionRepositoryInterface {
  save(transaction: NewTransaction): Promise<StoredTransaction>;

  /** Used for idempotency: one email yields at most one transaction per tenant. */
  findByEmailId(userId: string, emailId: string): Promise<StoredTransaction | null>;

  /**
   * Find a recently-stored transaction matching the same exact amount, currency,
   * and direction for the same tenant, within the window. Used to skip duplicate
   * ingestion of the same purchase (e.g. the bank sends an auth then a posted
   * notification, or two providers deliver one message). The tight window keeps
   * this from suppressing a legitimate repeat charge of the same amount.
   */
  findRecentDuplicate(criteria: RecentDuplicateCriteria): Promise<StoredTransaction | null>;
}

export interface StoredTransaction {
  id: string;
  merchant: string;
  amount: number;
  currency: string;
}

export interface NewTransaction {
  userId: string;
  emailId: string;
  emailSubject: string;
  emailDate: Date;
  emailFrom: string;
  rawEmailText: string;
  transactionDate: Date;
  merchant: string;
  amount: number;
  currency: string;
  category: string;
  transactionType: 'debit' | 'credit';
  bankName: string;
  accountNumber: string;
  confidence: number;
  isFixedExpense: boolean;
  /** Set when the result did not pass the checks against its email. */
  needsReview?: boolean;
  creditCardId?: string;
  cardRole?: CardRole;
  workflowId: string;
  workflowRunId: string;
  extractedData: Record<string, unknown>;
}

export interface RecentDuplicateCriteria {
  userId: string;
  amount: number;
  currency: string;
  transactionType: 'debit' | 'credit';
  /** Anchor date for the lookback window — typically the new transaction's date. */
  near: Date;
  /** Window size in minutes, applied symmetrically around `near`. */
  windowMinutes: number;
}
