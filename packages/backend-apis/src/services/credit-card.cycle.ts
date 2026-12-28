/**
 * One statement cycle of a card: its dates, minimum payment, loan instalments,
 * interest and fees. Pure: no clock, no database. The method and its source are in
 * the add-credit-cards design.md; the regulator's annexes are the test fixtures.
 *
 * A cycle runs from the day after a statement closes through the next closing day,
 * both included.
 */
import type { BankCharge } from '../../../temporal-workflows/src/shared/bank-charge';
import { addDays, dayInMonth, type Day } from '../../../temporal-workflows/src/shared/calendar';
import { round2 } from '../../../temporal-workflows/src/shared/money';

export interface CardFee {
  /** `rate`: percent a year on the days it applies. `fixed`: an amount per cycle. */
  type: 'rate' | 'fixed';
  value: number;
}

export interface CardTerms {
  creditLimit: number;
  /** Percent a year, e.g. 84. */
  annualInterestRate: number;
  statementDay: number;
  paymentDueDay: number;
  /** Share of the current principal in the minimum payment, e.g. 1/12. */
  minimumPaymentShare: number;
  lateFee?: CardFee | null;
  overLimitFee?: CardFee | null;
}

export interface CardStatement {
  closingDate: Day;
  principal: number;
  /** Unpaid interest and fees. They never earn interest. */
  charges: number;
  /** The part of `principal` that earlier minimum payments left unpaid. */
  overduePrincipal: number;
  /** Money the user is owed; new purchases use it up. */
  credit?: number;
  /** Its minimum payment is not asked for. */
  isMinimumMet?: boolean;
}

export interface CardLoan {
  amount: number;
  /** Percent a year; 0 for a zero-interest plan. */
  annualRate: number;
  payments: number;
  /** Instalments already billed, counting the entered statement's. */
  paymentsBilled: number;
}

/**
 * A linked transaction. Payments and refunds both reduce the debt (`credit`). A bank
 * charge is not a purchase: it is what the calculator would otherwise estimate.
 */
export interface CardActivity {
  date: Day;
  amount: number;
  kind: 'purchase' | 'credit' | BankCharge;
}

export interface CardInput {
  terms: CardTerms;
  statement: CardStatement;
  loans: CardLoan[];
  activity: CardActivity[];
}

export interface CycleCharges {
  interest: number;
  lateFee: number;
  overLimitFee: number;
  loanInterest: number;
  total: number;
}

/** A bank can announce a cycle's charges this many days after it closes. */
const CHARGE_NOTICE_DAYS = 5;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

export function nextClosingDate(closingDate: Day, statementDay: number): Day {
  return dayInMonth(closingDate, 1, statementDay);
}

export function dueDateAfter(closingDate: Day, paymentDueDay: number): Day {
  const sameMonth = dayInMonth(closingDate, 0, paymentDueDay);
  return sameMonth > closingDate ? sameMonth : dayInMonth(closingDate, 1, paymentDueDay);
}

// ---------------------------------------------------------------------------
// Loans and minimum payment
// ---------------------------------------------------------------------------

export interface Instalment {
  principal: number;
  interest: number;
}

/** Every instalment of a loan with equal payments over the unpaid balance. */
export function loanInstalments(loan: CardLoan): Instalment[] {
  const rate = loan.annualRate / 100 / 12;
  const payment = round2(
    rate === 0
      ? loan.amount / loan.payments
      : // 1 − (1 + rate)^−payments, in a form that stays exact for tiny rates.
        (loan.amount * rate) / -Math.expm1(-loan.payments * Math.log1p(rate)),
  );
  const instalments: Instalment[] = [];
  let balance = loan.amount;
  for (let n = 1; n <= loan.payments; n++) {
    const interest = round2(balance * rate);
    // The last instalment clears what rounding left.
    const principal =
      n === loan.payments ? balance : Math.max(0, Math.min(balance, round2(payment - interest)));
    instalments.push({ principal, interest });
    balance = round2(balance - principal);
  }
  return instalments;
}

export function minimumPayment(
  statement: CardStatement,
  instalmentPrincipal: number,
  share: number,
): number {
  const overdue = Math.min(statement.principal, statement.overduePrincipal);
  const instalments = Math.min(statement.principal - overdue, instalmentPrincipal);
  const current = statement.principal - overdue - instalments;
  return round2(statement.charges + overdue + instalments + current * share);
}

// ---------------------------------------------------------------------------
// One cycle
// ---------------------------------------------------------------------------

/** A statement in force, with what rolling it forward needs. */
export interface OpenStatement extends CardStatement {
  credit: number;
  /** This statement's loan instalments, inside `principal`. */
  instalmentPrincipal: number;
  /** The part of `charges` that an earlier minimum payment left unpaid. */
  overdueCharges: number;
}

export interface CycleState {
  dueDate: Day;
  minimum: number;
  paid: number;
  charges: number;
  principal: number;
  /** Purchases not billed yet. Negative when payments left a credit. */
  unbilled: number;
  unpaidMinimumPrincipal: number;
  averagePrincipal: number;
  latePrincipalDays: number;
  overLimitFee: number;
  daysOver: number;
}

/**
 * `amountDays` adds up the amount over the days it applies. `applies` only matters
 * to a fixed fee: a rate over zero days is already zero.
 */
function feeAmount(rule: CardFee | null | undefined, amountDays: number, applies: boolean): number {
  if (!rule) return 0;
  if (rule.type === 'fixed') return applies ? round2(rule.value) : 0;
  return round2((amountDays * rule.value) / 100 / 360);
}

/** Plays the cycle after `statement` day by day, through `lastDay`. */
export function runCycle(
  terms: CardTerms,
  statement: OpenStatement,
  activity: CardActivity[],
  lastDay: Day,
): CycleState {
  const dueDate = dueDateAfter(statement.closingDate, terms.paymentDueDay);
  const minimum = statement.isMinimumMet
    ? 0
    : minimumPayment(statement, statement.instalmentPrincipal, terms.minimumPaymentShare);
  const minimumPrincipal = round2(minimum - statement.charges);

  const cycleActivity = activity.filter((a) => a.date > statement.closingDate && a.date <= lastDay);
  let { charges, principal } = statement;
  let unbilled = -statement.credit;
  let paid = 0;
  let days = 0;
  let principalDays = 0;
  let latePrincipalDays = 0;
  let excessDays = 0;
  let daysOver = 0;
  const unpaidMinimumPrincipal = () =>
    Math.max(0, round2(minimumPrincipal - (statement.principal - principal)));

  for (let day = addDays(statement.closingDate, 1); day <= lastDay; day = addDays(day, 1)) {
    // Late days count up to and including the day of the payment.
    if (day > dueDate) latePrincipalDays += unpaidMinimumPrincipal();

    for (const { date, amount, kind } of cycleActivity) {
      if (date !== day) continue;
      if (kind === 'purchase') {
        unbilled = round2(unbilled + amount);
        continue;
      }
      if (kind !== 'credit') continue;
      paid = round2(paid + amount);
      const toCharges = Math.min(charges, amount);
      const toPrincipal = Math.min(principal, round2(amount - toCharges));
      charges = round2(charges - toCharges);
      principal = round2(principal - toPrincipal);
      unbilled = round2(unbilled - (amount - toCharges - toPrincipal));
    }

    days += 1;
    principalDays += principal;
    const excess = principal + unbilled - terms.creditLimit;
    if (excess > 0) {
      excessDays += excess;
      daysOver += 1;
    }
  }

  return {
    dueDate,
    minimum,
    paid,
    charges,
    principal,
    unbilled,
    unpaidMinimumPrincipal: unpaidMinimumPrincipal(),
    averagePrincipal: days > 0 ? principalDays / days : 0,
    latePrincipalDays,
    overLimitFee: feeAmount(terms.overLimitFee, excessDays, daysOver > 0),
    daysOver,
  };
}

/** Credits dated through the due date, which can fall on or after the next closing. */
export function paidByDueDate(statement: CardStatement, dueDate: Day, activity: CardActivity[]): number {
  const paid = activity
    .filter((a) => a.kind === 'credit' && a.date > statement.closingDate && a.date <= dueDate)
    .reduce((sum, a) => sum + a.amount, 0);
  return round2(paid);
}

/** What the bank itself said it charged for a cycle; 0 when it said nothing. */
export type RecordedCharges = Record<BankCharge, number>;

/** The bank charges that belong to the cycle between two closing days. */
export function recordedCharges(activity: CardActivity[], previousClosing: Day, closing: Day): RecordedCharges {
  const first = addDays(previousClosing, CHARGE_NOTICE_DAYS + 1);
  const last = addDays(closing, CHARGE_NOTICE_DAYS);
  const own = activity.filter((a) => a.date >= first && a.date <= last);
  const total = (kind: BankCharge) =>
    round2(own.filter((a) => a.kind === kind).reduce((sum, a) => sum + a.amount, 0));
  return { interest: total('interest'), fee: total('fee') };
}

export function fullAmount(statement: CardStatement): number {
  return round2(statement.principal + statement.charges);
}

/** Closes the cycle after `statement`: what it charges and the statement it produces. */
export function closeCycle(
  terms: CardTerms,
  statement: OpenStatement,
  instalment: Instalment,
  activity: CardActivity[],
  today: Day,
): { charges: CycleCharges; recorded: RecordedCharges; next: OpenStatement } {
  const closingDate = nextClosingDate(statement.closingDate, terms.statementDay);
  const cycle = runCycle(terms, statement, activity, closingDate);

  const isDue = today > cycle.dueDate;
  const paid = paidByDueDate(statement, cycle.dueDate, activity);
  // A charge the bank announced replaces its estimate; adding both would count it twice.
  const recorded = recordedCharges(activity, statement.closingDate, closingDate);
  const estimatedInterest =
    isDue && paid < fullAmount(statement)
      ? round2((cycle.averagePrincipal * terms.annualInterestRate) / 100 / 12)
      : 0;
  const interest = recorded.interest || estimatedInterest;
  const estimatedLateFee = feeAmount(
    terms.lateFee,
    cycle.latePrincipalDays,
    isDue && paid < cycle.minimum,
  );
  const isOverLimitFee = estimatedLateFee === 0 && cycle.overLimitFee > 0;
  const lateFee = recorded.fee ? (isOverLimitFee ? 0 : recorded.fee) : estimatedLateFee;
  const overLimitFee = recorded.fee ? (isOverLimitFee ? recorded.fee : 0) : cycle.overLimitFee;
  const total = round2(interest + lateFee + overLimitFee + instalment.interest);

  // A due date after this closing has not been missed yet; only what was already
  // overdue carries on.
  const missed = cycle.dueDate <= closingDate && !statement.isMinimumMet;

  // A credit balance pays the new principal first, then the new charges.
  const principal = round2(cycle.principal + cycle.unbilled + instalment.principal);
  const owedCharges = round2(cycle.charges + total);
  const creditForCharges = Math.min(owedCharges, Math.max(0, -principal));

  return {
    charges: { interest, lateFee, overLimitFee, loanInterest: instalment.interest, total },
    recorded,
    next: {
      closingDate,
      principal: Math.max(0, principal),
      charges: round2(owedCharges - creditForCharges),
      overduePrincipal: missed
        ? cycle.unpaidMinimumPrincipal
        : Math.max(0, round2(statement.overduePrincipal - (statement.principal - cycle.principal))),
      overdueCharges: missed
        ? cycle.charges
        : Math.max(0, round2(statement.overdueCharges - (statement.charges - cycle.charges))),
      instalmentPrincipal: instalment.principal,
      credit: round2(Math.max(0, -principal) - creditForCharges),
    },
  };
}
