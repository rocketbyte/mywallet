/**
 * Links stored transactions to the tenant's cards by their last four digits.
 * Queries the database: activities and services only, never workflow code.
 */
import { CreditCard } from '../models/credit-card.model';
import { Transaction, CardRole } from '../models/transaction.model';

export interface CardLink {
  creditCardId: string;
  cardRole: CardRole;
}

/**
 * The link for a transaction being ingested, or null unless its account digits
 * match exactly one card. A `transfer` to a card is a payment of its debt.
 */
export async function findCardLink(
  userId: string,
  accountNumber: string | null | undefined,
  category: string,
): Promise<CardLink | null> {
  const digits = String(accountNumber ?? '').replace(/\D/g, '');
  if (digits.length < 4) return null;

  const cards = await CreditCard.find({ userId, lastFour: digits.slice(-4) })
    .select('_id')
    .limit(2)
    .lean();
  if (cards.length !== 1) return null;
  return {
    creditCardId: String(cards[0]._id),
    cardRole: category.toLowerCase() === 'transfer' ? 'payment' : 'purchase',
  };
}

/**
 * Links the transactions stored before a card was registered, by the same rule.
 * Rows already linked are left alone, and a payment whose card was deleted
 * stays a payment.
 */
export async function linkStoredTransactions(
  userId: string,
  card: { id: string; lastFour: string },
): Promise<void> {
  if ((await CreditCard.countDocuments({ userId, lastFour: card.lastFour })) !== 1) return;

  // The account may be stored masked ("****4242") or with separators.
  const accountNumber = new RegExp(`${card.lastFour.split('').join('\\D*')}\\D*$`);
  const unlinked = { userId, creditCardId: null, accountNumber };
  await Transaction.updateMany(
    { ...unlinked, $or: [{ category: /^transfer$/i }, { cardRole: 'payment' }] },
    { $set: { creditCardId: card.id, cardRole: 'payment' } },
  );
  await Transaction.updateMany(unlinked, {
    $set: { creditCardId: card.id, cardRole: 'purchase' },
  });
}
