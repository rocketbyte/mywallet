import { Schema, model, Document } from 'mongoose';

export interface EmailInterface extends Document {
  // Tenant Identifier
  userId: string;            // Tenant/User identifier for multi-tenancy

  // Gmail Identifiers
  emailId: string;           // Gmail message ID (unique per tenant)
  threadId: string;          // Gmail thread ID

  // Email Headers
  from: string;
  to: string;
  subject: string;
  date: Date;

  // Email Content
  body: string;              // Plain text body (HTML stripped)
  snippet: string;           // Gmail snippet
  rawHtml?: string;          // Optional: full HTML if needed

  // Processing Status
  isProcessed: boolean;      // Has this been processed?
  processedAt?: Date;        // When was it processed?
  processingWorkflowId?: string;  // Which workflow processed it

  // Pattern Matching
  matchedPatternId?: string; // Which pattern matched
  matchedPatternName?: string;

  // Transaction Link
  transactionId?: string;    // Link to extracted transaction (if any)

  // Processing Metadata
  processingError?: string;  // Error message if processing failed
  confidence?: number;       // Extraction confidence (if processed)

  // Audit Fields
  createdAt: Date;
  updatedAt: Date;
  fetchedAt: Date;          // When was this email fetched from Gmail
  fetchedBy: string;        // Which workflow/schedule fetched it
}

const EmailSchema = new Schema<EmailInterface>({
  userId: { type: String, required: true },
  emailId: { type: String, required: true },
  threadId: { type: String, required: true },

  from: { type: String, required: true },
  // An email may have no subject or text, which Mongoose does not accept as "required".
  to: { type: String, default: '' },
  subject: { type: String, default: '' },
  date: { type: Date, required: true },

  body: { type: String, default: '' },
  snippet: { type: String, default: '' },
  rawHtml: { type: String },

  isProcessed: { type: Boolean, default: false },
  processedAt: { type: Date },
  processingWorkflowId: { type: String },

  matchedPatternId: { type: String },
  matchedPatternName: { type: String },

  transactionId: { type: String },

  processingError: { type: String },
  confidence: { type: Number, min: 0, max: 1 },

  fetchedAt: { type: Date, default: Date.now },
  fetchedBy: { type: String, required: true }
}, {
  timestamps: true,
  collection: 'emails'
});

// Compound unique index for per-tenant deduplication
EmailSchema.index({ userId: 1, emailId: 1 }, { unique: true });

// The list, with and without its status filter.
EmailSchema.index({ userId: 1, date: -1, _id: -1 });
EmailSchema.index({ userId: 1, isProcessed: 1, date: -1, _id: -1 });
// Text search. The tenant comes first, so a search never reads another tenant's emails.
EmailSchema.index({ userId: 1, subject: 'text', body: 'text' });

export const Email = model<EmailInterface>('Email', EmailSchema);
