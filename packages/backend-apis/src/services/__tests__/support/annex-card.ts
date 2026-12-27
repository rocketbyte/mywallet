/** The card of the regulator's annexes (Circular SB 005/13, 12 June 2013). */
import type { CardActivity, CardInput, CardStatement } from '../../credit-card.cycle';

export const CLOSED_MARCH: CardStatement = {
  closingDate: '2013-03-31',
  principal: 50_000,
  charges: 3_000,
  overduePrincipal: 0,
};

/** The card of the annexes: 84% interest, 60% late fee, 66% over-limit fee. */
export function annexCard(over: Partial<CardInput> = {}): CardInput {
  return {
    terms: {
      creditLimit: 100_000,
      annualInterestRate: 84,
      statementDay: 31,
      paymentDueDay: 20,
      minimumPaymentShare: 1 / 12,
      lateFee: { type: 'rate', value: 60 },
      overLimitFee: { type: 'rate', value: 66 },
    },
    statement: CLOSED_MARCH,
    loans: [],
    activity: [],
    ...over,
  };
}

export const purchase = (date: string, amount: number): CardActivity => ({ date, amount, kind: 'purchase' });
export const payment = (date: string, amount: number): CardActivity => ({ date, amount, kind: 'credit' });

export const APRIL = [
  purchase('2013-04-11', 45_000),
  payment('2013-04-15', 25_000),
  purchase('2013-04-24', 20_000),
];

export const CLOSED_APRIL: CardStatement = {
  closingDate: '2013-04-30',
  principal: 93_000,
  charges: 3_178.67,
  overduePrincipal: 0,
};
