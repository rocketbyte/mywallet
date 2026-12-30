/**
 * A card today, what a payment would do and what it costs in a month. Pure: no clock,
 * no database. The card starts from the last statement the user entered and is rolled
 * forward one cycle at a time (`credit-card.cycle.ts`) from its activity.
 */
import { addDays, dayInMonth, monthDays, type Day } from '../../../temporal-workflows/src/shared/calendar';
import { round2 } from '../../../temporal-workflows/src/shared/money';
import {
  closeCycle,
  fullAmount,
  loanInstalments,
  nextClosingDate,
  paidByDueDate,
  recordedCharges,
  runCycle,
  type CardActivity,
  type CardInput,
  type CycleCharges,
  type CycleState,
  type Instalment,
  type OpenStatement,
  type RecordedCharges,
} from './credit-card.cycle';

export interface CardStatus {
  statement: {
    closingDate: Day;
    dueDate: Day;
    nextClosingDate: Day;
    /** True when the system rolled it forward instead of the user entering it. */
    isEstimated: boolean;
    principal: number;
    interestAndFees: number;
    overduePrincipal: number;
    /** Paying this by the due date avoids interest. */
    fullAmount: number;
    minimumPayment: number;
    /** Payments and refunds since the statement closed. */
    paid: number;
    remaining: { total: number; interestAndFees: number; principal: number };
    remainingMinimum: number;
    /** A minimum payment, this statement's or an earlier one's, was missed and is still owed. */
    isOverdue: boolean;
  };
  /** Everything owed today, purchases since the statement included. Negative: credit. */
  balance: { total: number; interestAndFees: number; principal: number };
  /** As the bank shows it: interest and fees use up credit too. */
  availableCredit: number;
  overLimit: { excess: number; paymentToLimit: number; daysOver: number; feeToDate: number };
  /** What the next statement will charge if nothing more is paid. */
  expectedCharges: CycleCharges;
  loans: {
    paymentsBilled: number;
    outstanding: number;
    nextInstalment: Instalment | null;
  }[];
}

export interface PaymentPreview {
  amount: number;
  toInterestAndFees: number;
  toPrincipal: number;
  /** Money beyond the whole debt; it becomes a credit balance. */
  excess: number;
  remainingStatement: number;
  remainingBalance: number;
  coversMinimum: boolean;
  expectedCharges: CycleCharges;
}

/** Later than any due date: asks what is charged if nothing more is paid. */
export const NO_MORE_PAYMENTS: Day = '9999-12-31';

interface RolledCard {
  /** The statement in force, its cycle so far and what that cycle will charge. */
  statement: OpenStatement;
  cycle: CycleState;
  expected: CycleCharges;
  /** The bank charges already announced for that cycle. */
  recorded: RecordedCharges;
  /** Cycles closed since the entered statement. */
  cycles: number;
  /** What each statement charged that no transaction shows, the entered one first. */
  closed: { closingDate: Day; estimated: number }[];
  /** The card's activity until today. */
  activity: CardActivity[];
  /** The loan instalments that join the statement closing after `cycles` cycles. */
  instalmentAt: (cycles: number) => Instalment;
}

/** A statement is in force from the day after it closes. */
export function rollForward(card: CardInput, today: Day): RolledCard {
  const { terms, loans } = card;
  const activity = card.activity.filter((a) => a.date <= today);
  const schedules = loans.map((loan) => ({ billed: loan.paymentsBilled, rows: loanInstalments(loan) }));
  const instalmentAt = (cycles: number): Instalment => {
    const rows = schedules.flatMap(({ billed, rows }) => rows[billed + cycles - 1] ?? []);
    return {
      principal: round2(rows.reduce((sum, i) => sum + i.principal, 0)),
      interest: round2(rows.reduce((sum, i) => sum + i.interest, 0)),
    };
  };
  let statement: OpenStatement = {
    credit: 0,
    ...card.statement,
    instalmentPrincipal: instalmentAt(0).principal,
    overdueCharges: 0,
  };
  /** Without what the bank announced: those transactions are expenses already. */
  const estimatedPart = (total: number, { interest, fee }: RecordedCharges) =>
    round2(Math.max(0, total - interest - fee));
  const { closingDate } = statement;
  const previousClosing = dayInMonth(closingDate, -1, terms.statementDay);
  const closed = [
    {
      closingDate,
      estimated: estimatedPart(statement.charges, recordedCharges(activity, previousClosing, closingDate)),
    },
  ];
  let cycles = 0;
  while (nextClosingDate(statement.closingDate, terms.statementDay) < today) {
    cycles += 1;
    const { charges, recorded, next } = closeCycle(
      terms,
      statement,
      instalmentAt(cycles),
      activity,
      today,
    );
    statement = next;
    closed.push({ closingDate: next.closingDate, estimated: estimatedPart(charges.total, recorded) });
  }
  const open = closeCycle(terms, statement, instalmentAt(cycles + 1), activity, NO_MORE_PAYMENTS);
  return {
    statement,
    cycle: runCycle(terms, statement, activity, today),
    expected: open.charges,
    recorded: open.recorded,
    cycles,
    closed,
    activity,
    instalmentAt,
  };
}

export function cardStatus(card: CardInput, today: Day): CardStatus {
  const { statement, cycle, expected, recorded, cycles } = rollForward(card, today);
  const principal = round2(cycle.principal + cycle.unbilled);
  const excess = round2(Math.max(0, principal - card.terms.creditLimit));
  const chargesOwed = round2(cycle.charges + recorded.interest + recorded.fee);
  const principalPaid = round2(statement.principal - cycle.principal);
  const chargesPaid = round2(statement.charges - cycle.charges);
  const remainingMinimum = round2(Math.max(0, cycle.minimum - cycle.paid));

  return {
    statement: {
      closingDate: statement.closingDate,
      dueDate: cycle.dueDate,
      nextClosingDate: nextClosingDate(statement.closingDate, card.terms.statementDay),
      isEstimated: cycles > 0,
      principal: statement.principal,
      interestAndFees: statement.charges,
      overduePrincipal: statement.overduePrincipal,
      fullAmount: fullAmount(statement),
      minimumPayment: cycle.minimum,
      paid: cycle.paid,
      remaining: {
        total: round2(cycle.charges + cycle.principal),
        interestAndFees: cycle.charges,
        principal: cycle.principal,
      },
      remainingMinimum,
      isOverdue:
        (today > cycle.dueDate && remainingMinimum > 0) ||
        principalPaid < statement.overduePrincipal ||
        chargesPaid < statement.overdueCharges,
    },
    balance: {
      total: round2(chargesOwed + principal),
      interestAndFees: chargesOwed,
      principal,
    },
    availableCredit: round2(Math.max(0, card.terms.creditLimit - chargesOwed - principal)),
    overLimit: {
      excess,
      paymentToLimit: excess > 0 ? round2(cycle.charges + excess) : 0,
      daysOver: cycle.daysOver,
      feeToDate: cycle.overLimitFee,
    },
    expectedCharges: expected,
    loans: card.loans.map((loan) => {
      const paymentsBilled = Math.min(loan.payments, loan.paymentsBilled + cycles);
      const unbilled = loanInstalments(loan).slice(paymentsBilled);
      return {
        paymentsBilled,
        outstanding: round2(unbilled.reduce((sum, i) => sum + i.principal, 0)),
        nextInstalment: unbilled[0] ?? null,
      };
    }),
  };
}

/** What paying `amount` today would do. Changes nothing. */
export function previewPayment(card: CardInput, amount: number, today: Day): PaymentPreview {
  // A statement entered on its own closing day takes payments from the next day.
  const firstDay = addDays(card.statement.closingDate, 1);
  const date = today > firstDay ? today : firstDay;
  const before = cardStatus(card, date);
  const after = cardStatus(
    { ...card, activity: [...card.activity, { date, amount, kind: 'credit' }] },
    date,
  );
  const toInterestAndFees = round2(
    before.balance.interestAndFees - after.balance.interestAndFees,
  );
  const excess = round2(Math.max(0, amount - Math.max(0, before.balance.total)));
  return {
    amount: round2(amount),
    toInterestAndFees,
    toPrincipal: round2(amount - toInterestAndFees - excess),
    excess,
    remainingStatement: after.statement.remaining.total,
    remainingBalance: after.balance.total,
    coversMinimum: after.statement.remainingMinimum === 0,
    expectedCharges: after.expectedCharges,
  };
}

/** What a card adds to a calendar month and no transaction shows. */
export interface MonthCost {
  /** Of the statement that closes in the month. */
  closingDate: Day;
  /** The due date that decides `ifUnpaid`; null when no statement is left to close in the month. */
  dueDate: Day | null;
  /** Certain already. Null before the month of the entered statement, when nothing is known. */
  charged: number | null;
  /** What the statement still to close would add to it if nothing more is paid. */
  ifUnpaid: number;
}

/**
 * The costs of the statement that closes in each month (`YYYY-MM`), without those the
 * bank announced. Before it closes, the certain ones are the loan interest and the
 * over-limit fee so far; the card interest and late fee join once the due date passes unpaid.
 */
export function monthCosts(card: CardInput, months: string[], today: Day): MonthCost[] {
  const { statement, cycle, expected, recorded, closed } = rollForward(card, today);
  const openClosing = nextClosingDate(statement.closingDate, card.terms.statementDay);
  const missedDueDate =
    today > cycle.dueDate && paidByDueDate(statement, cycle.dueDate, card.activity) < fullAmount(statement);
  let certain = expected.loanInterest;
  if (!recorded.fee) certain += cycle.overLimitFee;
  if (missedDueDate && !recorded.fee) certain += expected.lateFee;
  if (missedDueDate && !recorded.interest) certain += expected.interest;
  const estimated = expected.total - recorded.interest - recorded.fee;

  return months.map((month) => {
    const isIn = (day: Day) => day.startsWith(`${month}-`);
    const isOpen = isIn(openClosing);
    const isKnown = month >= card.statement.closingDate.slice(0, 7);
    const billed = closed.filter((c) => isIn(c.closingDate)).reduce((sum, c) => sum + c.estimated, 0);
    return {
      closingDate: dayInMonth(`${month}-01`, 0, card.terms.statementDay),
      dueDate: isOpen ? cycle.dueDate : null,
      charged: isKnown ? round2(billed + (isOpen ? certain : 0)) : null,
      ifUnpaid: isOpen ? round2(Math.max(0, estimated - certain)) : 0,
    };
  });
}

/** The card's certain cost in a calendar month (`month` 1-12) that no transaction shows. */
export function costsInMonth(card: CardInput, year: number, month: number, today: Day): number {
  const [{ charged }] = monthCosts(card, [monthDays(year, month).first.slice(0, 7)], today);
  return charged ?? 0;
}
