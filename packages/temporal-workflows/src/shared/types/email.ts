/** The email-processing workflow and its activities. */

export interface EmailProcessingInput {
  userId: string;
  workflowId: string;
  workflowRunId: string;
  searchQuery?: string;      // Optional: for manual triggers
  emailIds?: string[];
  maxResults?: number;
  afterDate?: Date;
}

export interface EmailProcessingResult {
  totalEmails: number;
  processedCount: number;
  /** Emails gated by the sender watchlist — never sent to the AI pipeline. */
  skippedCount: number;
  failedCount: number;
  transactions: SavedTransaction[];
  errors: Array<{
    emailId: string;
    error: string;
    confidence?: number;
  }>;
}

export interface FetchEmailsInput {
  userId: string;
  query: string;
  maxResults?: number;
  afterDate?: Date;
}

export interface Email {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: Date;
  body: string;
  snippet: string;
}

export interface SavedTransaction {
  id: string;
  emailId?: string;
  transactionDate: Date;
  merchant: string;
  amount: number;
  category: string;
}

export interface SaveEmailInput {
  userId: string;
  emailId: string;
  threadId?: string;
  from: string;
  to: string;
  subject: string;
  date: Date;
  body?: string;
  snippet?: string;
  rawHtml?: string;
  fetchedBy: string;
}

export interface SavedEmail {
  id: string;
  emailId: string;
  subject: string;
  from: string;
  date: Date;
  body?: string;
  threadId?: string;
  snippet?: string;
  isProcessed: boolean;
}

export interface UpdateEmailProcessingInput {
  userId: string;
  emailId: string;
  isProcessed: boolean;
  processedAt: Date;
  processingWorkflowId: string;
  matchedPatternId?: string;
  matchedPatternName?: string;
  transactionId?: string;
  confidence?: number;
  processingError?: string;
}

export interface GetEmailsByIdsInput {
  userId: string;
  emailIds: string[];
}

export interface StartEmailProcessingWorkflowInput {
  userId: string;
  emailIds: string[];
  workflowIdPrefix: string;
}

export interface StartEmailProcessingWorkflowOutput {
  workflowId: string;
  runId: string;
  emailCount: number;
}
