/**
 * Starts a card from the balance its bank showed at a moment. Worked out on every read,
 * so a purchase from before that moment that arrives later changes what is billed or
 * not, never the debt. Pure: no clock, no database.
 */
import { dayInMonth, type Day } from '../../../temporal-workflows/src/shared/calendar';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import { cardStatus } from './credit-card.calculator';
import { dueDateAfter, minimumPayment, type CardActivity, type CardInput } from './credit-card.cycle';

export interface BankBalance {
  day: Day;
  /** Everything owed, interest and fees included. Negative: money in the user's favour. */
  owed: number;
  /** The part of `owed` that is interest and fees. Only used without a known statement. */
  interestAndFees: number;
  /** Whether the amounts of the statement in force that day were entered. */
  isStatementKnown: boolean;
}

/** The latest statement that is in force on a day: it closed before it. */
export function lastClosingDate(day: Day, statementDay: number): Day {
  const closing = dayInMonth(day, 0, statementDay);
  return closing < day ? closing : dayInMonth(day, -1, statementDay);
}

/** `before` and `after`: the card's activity on each side of the moment of the balance. */
export function startFromBalance(
  card: Omit<CardInput, 'activity'>,
  balance: BankBalance,
  before: CardActivity[],
  after: CardActivity[],
): CardInput {
  return balance.isStatementKnown
    ? withUnrecorded(card, balance, before, after)
    : withDerivedStatement(card, balance, before, after);
}

/** With the statement known, what the records do not explain was bought or paid since. */
function withUnrecorded(
  card: Omit<CardInput, 'activity'>,
  { day, owed }: BankBalance,
  before: CardActivity[],
  after: CardActivity[],
): CardInput {
  const recorded = cardStatus({ ...card, activity: before }, day).balance.total;
  const missing = round2(owed - recorded);
  if (missing === 0) return { ...card, activity: [...before, ...after] };

  // The day of an unrecorded payment is not known; it is taken as made on time.
  const dueDate = dueDateAfter(card.statement.closingDate, card.terms.paymentDueDay);
  const unrecorded: CardActivity =
    missing > 0
      ? { date: day, amount: missing, kind: 'purchase' }
      : { date: day < dueDate ? day : dueDate, amount: -missing, kind: 'credit' };
  return { ...card, activity: [...before, unrecorded, ...after] };
}

/**
 * Without the statement, everything but the recorded purchases counts as billed: the
 * most that can be due, so the user is never told to pay too little.
 */
function withDerivedStatement(
  card: Omit<CardInput, 'activity'>,
  { day, owed, interestAndFees: charges }: BankBalance,
  before: CardActivity[],
  after: CardActivity[],
): CardInput {
  const { closingDate } = card.statement;
  const total = (kind: CardActivity['kind']) =>
    before.filter((a) => a.kind === kind && a.date > closingDate).reduce((sum, a) => sum + a.amount, 0);
  const billed = round2(owed - charges - total('purchase'));
  const principal = Math.max(0, billed);

  const paid = total('credit');
  const billedBeforePaying = { closingDate, principal: principal + paid, charges, overduePrincipal: 0 };
  const isPastDue = day > dueDateAfter(closingDate, card.terms.paymentDueDay);
  return {
    ...card,
    statement: {
      closingDate,
      principal,
      charges,
      overduePrincipal: 0,
      credit: Math.max(0, -billed),
      // Whether it was paid before is not known after the due date: do not raise an alarm.
      isMinimumMet:
        isPastDue || (paid > 0 && paid >= minimumPayment(billedBeforePaying, 0, card.terms.minimumPaymentShare)),
    },
    // The balance already includes the earlier payments and bank charges.
    activity: [...before.filter((a) => a.kind === 'purchase' || a.date <= closingDate), ...after],
  };
}
