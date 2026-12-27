/** Stored emails, always scoped to a tenant: message ids are unique only within one. */
export interface EmailRepositoryInterface {
  findById(userId: string, emailId: string): Promise<SavedEmail | null>;
  updateProcessingStatus(userId: string, emailId: string, status: ProcessingStatus): Promise<void>;
}

export interface SavedEmail {
  emailId: string;
  subject: string;
  from: string;
  date: Date;
  body?: string;
}

export interface ProcessingStatus {
  isProcessed: boolean;
  processedAt: Date;
  workflowId?: string;
  transactionId?: string;
  confidence?: number;
  /** Why a processed email has no transaction. */
  processingError?: string;
  matchedPatternId?: string;
  matchedPatternName?: string;
}
