import { Schema, model, Document } from 'mongoose';

/** A mailbox link that a user started and has not finished. Deleted when it is used. */
export interface EmailLinkRequestInterface extends Document {
  /** Hash of the single-use code in the OAuth `state`; the code itself is not stored. */
  codeHash: string;
  userId: string;
  email: string;
  provider: string;
  expiresAt: Date;
}

const EmailLinkRequestSchema = new Schema<EmailLinkRequestInterface>(
  {
    codeHash: { type: String, required: true, unique: true },
    userId: { type: String, required: true },
    email: { type: String, required: true },
    provider: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'email_link_requests' },
);

// MongoDB removes expired requests by itself.
EmailLinkRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailLinkRequest = model<EmailLinkRequestInterface>(
  'EmailLinkRequest',
  EmailLinkRequestSchema,
);
