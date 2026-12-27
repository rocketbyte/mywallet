/**
 * Card arithmetic: cycle dates, interest, fees, minimum payment, payment split
 * and loans. Pure: no clock, no database. The method and its source are in the
 * add-credit-cards design.md; the regulator's annexes are the test fixtures.
 *
 * A card starts from the last statement the user entered and is rolled forward
 * one cycle at a time from its activity. A cycle runs from the day after a
 * statement closes through the next closing day, both included.
 */
import { round2 } from '../../../temporal-workflows/src/shared/money';

/** A calendar day as `YYYY-MM-DD`; plain string comparison orders them. */
export type Day = string;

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
}

export interface CardLoan {
  amount: number;
  /** Percent a year; 0 for a zero-interest plan. */
  annualRate: number;
  payments: number;
  /** Instalments already billed, counting the entered statement's. */
  paymentsBilled: number;
}

/** A linked transaction. Payments and refunds both reduce the debt (`credit`). */
export interface CardActivity {
  date: Day;
  amount: number;
  kind: 'purchase' | 'credit';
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
const NO_MORE_PAYMENTS: Day = '9999-12-31';

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function toDay(date: Date): Day {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: Day, days: number): Day {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toDay(date);
}

/** `dayOfMonth` in the month `offset` months after `day`'s, or that month's last day. */
export function dayInMonth(day: Day, offset: number, dayOfMonth: number): Day {
  const [year, month] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
  return toDay(new Date(Date.UTC(year, month - 1 + offset, Math.min(dayOfMonth, lastDay))));
}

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

interface Instalment {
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
interface OpenStatement extends CardStatement {
  /** Money the user is owed; new purchases use it up. */
  credit: number;
  /** This statement's loan instalments, inside `principal`. */
  instalmentPrincipal: number;
  /** The part of `charges` that an earlier minimum payment left unpaid. */
  overdueCharges: number;
}

interface CycleState {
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
function runCycle(
  terms: CardTerms,
  statement: OpenStatement,
  activity: CardActivity[],
  lastDay: Day,
): CycleState {
  const dueDate = dueDateAfter(statement.closingDate, terms.paymentDueDay);
  const minimum = minimumPayment(statement, statement.instalmentPrincipal, terms.minimumPaymentShare);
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
function paidByDueDate(statement: CardStatement, dueDate: Day, activity: CardActivity[]): number {
  const paid = activity
    .filter((a) => a.kind === 'credit' && a.date > statement.closingDate && a.date <= dueDate)
    .reduce((sum, a) => sum + a.amount, 0);
  return round2(paid);
}

function fullAmount(statement: CardStatement): number {
  return round2(statement.principal + statement.charges);
}

/** Closes the cycle after `statement`: what it charges and the statement it produces. */
function closeCycle(
  terms: CardTerms,
  statement: OpenStatement,
  instalment: Instalment,
  activity: CardActivity[],
  today: Day,
): { charges: CycleCharges; next: OpenStatement } {
  const closingDate = nextClosingDate(statement.closingDate, terms.statementDay);
  const cycle = runCycle(terms, statement, activity, closingDate);

  const isDue = today > cycle.dueDate;
  const paid = paidByDueDate(statement, cycle.dueDate, activity);
  const interest =
    isDue && paid < fullAmount(statement)
      ? round2((cycle.averagePrincipal * terms.annualInterestRate) / 100 / 12)
      : 0;
  const lateFee = feeAmount(
    terms.lateFee,
    cycle.latePrincipalDays,
    isDue && paid < cycle.minimum,
  );
  const { overLimitFee } = cycle;
  const total = round2(interest + lateFee + overLimitFee + instalment.interest);

  // A due date after this closing has not been missed yet; only what was already
  // overdue carries on.
  const missed = cycle.dueDate <= closingDate;

  // A credit balance pays the new principal first, then the new charges.
  const principal = round2(cycle.principal + cycle.unbilled + instalment.principal);
  const owedCharges = round2(cycle.charges + total);
  const creditForCharges = Math.min(owedCharges, Math.max(0, -principal));

  return {
    charges: { interest, lateFee, overLimitFee, loanInterest: instalment.interest, total },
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

// ---------------------------------------------------------------------------
// The card today
// ---------------------------------------------------------------------------

interface RolledCard {
  /** The statement in force, its cycle so far and what that cycle will charge. */
  statement: OpenStatement;
  cycle: CycleState;
  expected: CycleCharges;
  /** Cycles closed since the entered statement. */
  cycles: number;
  /** What each statement charged, the entered one first. */
  closed: { closingDate: Day; total: number }[];
}

/** A statement is in force from the day after it closes. */
function rollForward(card: CardInput, today: Day): RolledCard {
  const { terms, loans } = card;
  const activity = card.activity.filter((a) => a.date <= today);
  const schedules = loans.map((loan) => ({ billed: loan.paymentsBilled, rows: loanInstalments(loan) }));
  /** The loan instalments that join the statement closing after `cycles` cycles. */
  const instalmentAt = (cycles: number): Instalment => {
    const rows = schedules.flatMap(({ billed, rows }) => rows[billed + cycles - 1] ?? []);
    return {
      principal: round2(rows.reduce((sum, i) => sum + i.principal, 0)),
      interest: round2(rows.reduce((sum, i) => sum + i.interest, 0)),
    };
  };
  let statement: OpenStatement = {
    ...card.statement,
    credit: 0,
    instalmentPrincipal: instalmentAt(0).principal,
    overdueCharges: 0,
  };
  const closed = [{ closingDate: statement.closingDate, total: statement.charges }];
  let cycles = 0;
  while (nextClosingDate(statement.closingDate, terms.statementDay) < today) {
    cycles += 1;
    const { charges, next } = closeCycle(
      terms,
      statement,
      instalmentAt(cycles),
      activity,
      today,
    );
    statement = next;
    closed.push({ closingDate: next.closingDate, total: charges.total });
  }
  return {
    statement,
    cycle: runCycle(terms, statement, activity, today),
    expected: closeCycle(
      terms,
      statement,
      instalmentAt(cycles + 1),
      activity,
      NO_MORE_PAYMENTS,
    ).charges,
    cycles,
    closed,
  };
}

export function cardStatus(card: CardInput, today: Day): CardStatus {
  const { statement, cycle, expected, cycles } = rollForward(card, today);
  const principal = round2(cycle.principal + cycle.unbilled);
  const excess = round2(Math.max(0, principal - card.terms.creditLimit));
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
      total: round2(cycle.charges + principal),
      interestAndFees: cycle.charges,
      principal,
    },
    availableCredit: round2(Math.max(0, card.terms.creditLimit - principal)),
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

/**
 * The card's certain cost in a calendar month (`month` 1-12): the charges of the
 * statement that closes in it. Before it closes, that is the loan interest and the
 * over-limit fee so far; the card interest and late fee join once the due date passes unpaid.
 */
export function costsInMonth(card: CardInput, year: number, month: number, today: Day): number {
  const inMonth = (day: Day) => day.startsWith(`${year}-${String(month).padStart(2, '0')}-`);
  const { statement, cycle, expected, closed } = rollForward(card, today);

  let total = closed.filter((c) => inMonth(c.closingDate)).reduce((sum, c) => sum + c.total, 0);
  if (inMonth(nextClosingDate(statement.closingDate, card.terms.statementDay))) {
    const missedDueDate =
      today > cycle.dueDate &&
      paidByDueDate(statement, cycle.dueDate, card.activity) < fullAmount(statement);
    total += expected.loanInterest + cycle.overLimitFee;
    if (missedDueDate) total += expected.interest + expected.lateFee;
  }
  return round2(total);
}
