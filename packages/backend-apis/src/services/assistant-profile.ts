import { User } from '../../../temporal-workflows/src/models';
import { resolveLanguage } from '../../../temporal-workflows/src/shared/alert-i18n';
import { walletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import type { Wallet } from '../queries/transaction-queries';

export interface AssistantProfile {
  wallet: Wallet;
  language: ReturnType<typeof resolveLanguage>;
}

/** What the assistant knows of a person before it is asked anything. */
export async function assistantProfile(userId: string): Promise<AssistantProfile> {
  const [wallet, user] = await Promise.all([walletSettings(userId), User.findById(userId).select('language').lean()]);
  return { wallet, language: resolveLanguage(user?.language) };
}
