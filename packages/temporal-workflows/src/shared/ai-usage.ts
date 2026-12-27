import { AiUsage } from '../models/ai-usage.model';
import { today, walletSettings } from './wallet-settings';

export type AiFeature = 'chat' | 'classify_email' | 'extract_transaction' | 'analyze_day' | 'analyze_month';

export interface TokenUsage {
  tokensIn: number;
  tokensOut: number;
  /** True when the provider did not report them. */
  isEstimate: boolean;
}

/** Who a call is for, so its tokens can be counted. */
export interface AiCaller {
  userId: string;
  feature: AiFeature;
}

/** About four characters a token, the usual rule when the provider reports nothing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** The provider's figures, or an estimate from what was sent and received. */
export function usageOf(
  reported: { prompt_tokens?: number; completion_tokens?: number } | null | undefined,
  sent: string,
  received: string,
): TokenUsage {
  if (reported?.prompt_tokens) {
    return { tokensIn: reported.prompt_tokens, tokensOut: reported.completion_tokens ?? 0, isEstimate: false };
  }
  return { tokensIn: estimateTokens(sent), tokensOut: estimateTokens(received), isEstimate: true };
}

/** Adds one call to the tenant's day. Counting must not break the call it counts. */
export async function recordAiUsage(
  { userId, feature }: AiCaller,
  model: string,
  { tokensIn, tokensOut, isEstimate }: TokenUsage,
  { failed = false } = {},
): Promise<void> {
  try {
    const day = today(await walletSettings(userId));
    await AiUsage.updateOne(
      { userId, day, feature, model },
      { $inc: { tokensIn, tokensOut, calls: 1, failedCalls: failed ? 1 : 0, estimatedCalls: isEstimate ? 1 : 0 } },
      { upsert: true },
    );
  } catch (error) {
    console.warn('Could not record AI usage', { userId, feature, error: (error as Error).message });
  }
}

/** Tokens in and out a feature used today, on the tenant's calendar. */
export async function tokensUsedToday(userId: string, feature: AiFeature): Promise<number> {
  const day = today(await walletSettings(userId));
  const [row] = await AiUsage.aggregate<{ total: number }>([
    { $match: { userId, day, feature } },
    { $group: { _id: null, total: { $sum: { $add: ['$tokensIn', '$tokensOut'] } } } },
  ]);
  return row?.total ?? 0;
}
