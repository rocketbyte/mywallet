import { Schema, model } from 'mongoose';

/** What a tenant's calls to a model used in a day, per feature and model. */
export interface AiUsageInterface {
  /** The data owner. */
  userId: string;
  /** `YYYY-MM-DD` in the tenant's timezone. */
  day: string;
  feature: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  calls: number;
  failedCalls: number;
  /** Calls whose tokens the provider did not report, so they were estimated. */
  estimatedCalls: number;
}

const count = { type: Number, default: 0 };

const AiUsageSchema = new Schema<AiUsageInterface>(
  {
    userId: { type: String, required: true },
    day: { type: String, required: true },
    feature: { type: String, required: true },
    model: { type: String, required: true },
    tokensIn: count,
    tokensOut: count,
    calls: count,
    failedCalls: count,
    estimatedCalls: count,
  },
  { timestamps: true, collection: 'ai_usage' },
);

AiUsageSchema.index({ userId: 1, day: 1, feature: 1, model: 1 }, { unique: true });

export const AiUsage = model<AiUsageInterface>('AiUsage', AiUsageSchema);
