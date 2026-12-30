/**
 * What a card adds in the next months in three cases: paying every statement in full, only
 * the minimum, or nothing. Pure, and without a formula of its own: it closes one cycle
 * after another as the card itself does (`credit-card.cycle.ts`). It assumes no new
 * purchases and the same terms.
 */
import { round2 } from '../../../temporal-workflows/src/shared/money';
import type { Day } from '../../../temporal-workflows/src/shared/calendar';
import { NO_MORE_PAYMENTS, rollForward } from './credit-card.calculator';
import { closeCycle, dueDateAfter, nextClosingDate, runCycle, type CardInput, type CycleState } from './credit-card.cycle';

export interface ProjectedTotals {
  /** The card's own, without that of its loans. */
  interest: number;
  fees: number;
  loanInterest: number;
  paid: number;
  owedAtEnd: number;
}

export interface ProjectedMonth extends Omit<ProjectedTotals, 'owedAtEnd'> {
  closingDate: Day;
  /** Principal, interest and fees after the statement closes, without instalments still to bill. */
  owed: number;
}

export interface ProjectedChoice extends ProjectedTotals {
  byMonth: ProjectedMonth[];
}

export type CardProjection = Record<PaymentChoice, ProjectedChoice>;

export const PAYMENT_CHOICES = ['full', 'minimum', 'none'] as const;
export type PaymentChoice = (typeof PAYMENT_CHOICES)[number];

/** What each choice pays in a cycle, from what is left of its statement. */
const PAYMENTS: Record<PaymentChoice, (cycle: CycleState) => number> = {
  full: ({ charges, principal }) => round2(charges + principal),
  minimum: ({ minimum, paid }) => round2(Math.max(0, minimum - paid)),
  none: () => 0,
};

export function projectCard(card: CardInput, months: number, today: Day): CardProjection {
  const project = (choice: PaymentChoice): ProjectedChoice => {
    const rolled = rollForward(card, today);
    const activity = [...rolled.activity];
    const byMonth: ProjectedMonth[] = [];
    let { statement } = rolled;
    for (let n = 1; n <= months; n++) {
      const closing = nextClosingDate(statement.closingDate, card.terms.statementDay);
      const dueDate = dueDateAfter(statement.closingDate, card.terms.paymentDueDay);
      // Today when it is overdue. In February a card due on the 31st closes before it is due.
      const payDay = [dueDate < today ? today : dueDate, closing].sort()[0];
      const paid = PAYMENTS[choice](runCycle(card.terms, statement, activity, payDay));
      if (paid > 0) activity.push({ date: payDay, amount: paid, kind: 'credit' });

      const { charges, next } = closeCycle(
        card.terms,
        statement,
        rolled.instalmentAt(rolled.cycles + n),
        activity,
        NO_MORE_PAYMENTS,
      );
      statement = next;
      byMonth.push({
        closingDate: closing,
        interest: charges.interest,
        fees: round2(charges.lateFee + charges.overLimitFee),
        loanInterest: charges.loanInterest,
        paid,
        owed: round2(next.principal + next.charges),
      });
    }
    const sum = (of: (month: ProjectedMonth) => number) => round2(byMonth.reduce((total, month) => total + of(month), 0));
    return {
      interest: sum((m) => m.interest),
      fees: sum((m) => m.fees),
      loanInterest: sum((m) => m.loanInterest),
      paid: sum((m) => m.paid),
      owedAtEnd: byMonth[byMonth.length - 1].owed,
      byMonth,
    };
  };
  return { full: project('full'), minimum: project('minimum'), none: project('none') };
}
