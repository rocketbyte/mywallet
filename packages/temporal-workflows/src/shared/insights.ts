/**
 * Every formula behind the insights, the spending pace and the analyses. Pure: no
 * clock and no queries. Each has its row in the raise-production-quality design.md.
 */
import { addDays, dayInMonth, daysBetween, monthDays, monthOf, type Day } from './calendar';
import { round2 } from './money';

/** Below this many days a month's own pace says nothing yet. */
const MIN_DAYS_FOR_PACE = 5;
/** Past the variable budget the pace is `near`; past this ratio of it, `over`. */
const PACE_NEAR_RATIO = 1.15;

const UNUSUAL_RATIO = 1.25;
const UNUSUAL_MIN_SHARE = 0.05;
const UNUSUAL_MIN_MONTHS = 2;

const RECURRING_MIN_CHARGES = 3;
const RECURRING_GAP_DAYS = { min: 25, max: 35 };
const RECURRING_AMOUNT_TOLERANCE = 0.1;
const RECURRING_MAX_AGE_DAYS = 40;
/** How far back charges are needed to find the ones that repeat. */
export const RECURRING_HISTORY_DAYS =
  RECURRING_MAX_AGE_DAYS + (RECURRING_MIN_CHARGES - 1) * RECURRING_GAP_DAYS.max;

/** `part ÷ whole` as a percentage with one decimal; null when the whole is 0. */
export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

export function savingsRate(income: number, expenses: number): number | null {
  return percentOf(income - expenses, income);
}

export function changePct(current: number, previous: number): number | null {
  return percentOf(current - previous, previous);
}

/**
 * The days a period is compared with: from the first of the month before it when it
 * starts on the first and stays in one month, otherwise the days just before it. A
 * shorter month before is compared whole.
 */
export function comparisonDays(first: Day, last: Day): { first: Day; last: Day } {
  const { year, month } = monthOf(first);
  const own = monthDays(year, month);
  if (first === own.first && last <= own.last) {
    const previousFirst = dayInMonth(first, -1, 1);
    return { first: previousFirst, last: dayInMonth(previousFirst, 0, Number(last.slice(8))) };
  }
  const days = daysBetween(first, last) + 1;
  return { first: addDays(first, -days), last: addDays(first, -1) };
}

/** Variable spending per day over the complete months that have data; null without any. */
export function usualDailyRate(months: { variable: number; days: number }[]): number | null {
  const days = months.reduce((sum, m) => sum + m.days, 0);
  return days > 0 ? months.reduce((sum, m) => sum + m.variable, 0) / days : null;
}

export interface MonthPace {
  /** Days of the month so far, today included. */
  daysElapsed: number;
  daysInMonth: number;
  /** Expenses so far that are not fixed. */
  variable: number;
  usualRate: number | null;
}

/** Variable spending at the end of the month; null while it is too early to tell. */
export function projectedVariable({ daysElapsed, daysInMonth, variable, usualRate }: MonthPace): number | null {
  if (usualRate === null && daysElapsed < MIN_DAYS_FOR_PACE) return null;
  const current = variable / daysElapsed;
  const weight = daysElapsed / daysInMonth;
  const expected = usualRate === null ? current : weight * current + (1 - weight) * usualRate;
  return variable + expected * (daysInMonth - daysElapsed);
}

/** Every expense at the end of the month. Fixed ones count once, posted or not. */
export function projectedExpenses(pace: MonthPace, fixedCommitment: number, fixedPosted: number): number | null {
  const variable = projectedVariable(pace);
  return variable === null ? null : round2(variable + Math.max(fixedCommitment, fixedPosted));
}

export interface Charge {
  merchant: string;
  category: string;
  amount: number;
  isFixed: boolean;
}

/**
 * Which expense of this month pays each of last month's fixed ones, each at most once.
 * The amount alone is enough, because a bank can change how it names the merchant. With
 * another amount the merchant must be the same, and the expense marked as fixed or close.
 */
export function paidFixedCharges<T extends Charge>(previous: T[], current: T[]): Map<T, T> {
  const paid = new Map<T, T>();
  const free = new Set(current);
  const match = (isPayment: (charge: T, expense: T) => boolean) => {
    for (const charge of previous) {
      if (paid.has(charge)) continue;
      const payment = [...free].find((e) => e.category === charge.category && isPayment(charge, e));
      if (!payment) continue;
      paid.set(charge, payment);
      free.delete(payment);
    }
  };
  // The surest matches first, so a looser one never takes their expense.
  match((charge, e) => e.merchant === charge.merchant && e.amount === charge.amount);
  match((charge, e) => e.amount === charge.amount);
  match(
    (charge, e) =>
      e.merchant === charge.merchant &&
      (e.isFixed || Math.abs(e.amount - charge.amount) <= RECURRING_AMOUNT_TOLERANCE * charge.amount),
  );
  return paid;
}

/** Fixed expenses that have not been posted yet this month. */
export function reservedForFixed(fixedCommitment: number, fixedPosted: number): number {
  return round2(Math.max(0, fixedCommitment - fixedPosted));
}

/** `balance` is what the budget shows; `daysLeft` counts today. */
export function safeToSpend(
  balance: number,
  reserved: number,
  daysLeft: number,
): { total: number; perDay: number } {
  const total = round2(Math.max(0, balance - reserved));
  return { total, perDay: round2(total / Math.max(1, daysLeft)) };
}

export type PaceStatus = 'under' | 'near' | 'over' | 'none';

/** The month's variable spending against the budget the fixed expenses leave for it. */
export function paceStatus(projected: number | null, totalBudget: number, variableBudget: number): PaceStatus {
  if (totalBudget <= 0 || projected === null) return 'none';
  if (variableBudget <= 0) return projected > 0 ? 'over' : 'under';
  const ratio = projected / variableBudget;
  if (ratio <= 1) return 'under';
  return ratio <= PACE_NEAR_RATIO ? 'near' : 'over';
}

/**
 * True when a category is far over its usual spending by this day of the month and the
 * excess matters. `pastMonths` has one figure per past month with data, 0 included.
 */
export function isUnusual(spent: number, pastMonths: number[], totalExpenses: number): boolean {
  if (pastMonths.length < UNUSUAL_MIN_MONTHS) return false;
  const usual = pastMonths.reduce((sum, n) => sum + n, 0) / pastMonths.length;
  return spent > UNUSUAL_RATIO * usual && spent - usual >= UNUSUAL_MIN_SHARE * totalExpenses;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface RecurringCharge {
  merchant: string;
  amount: number;
  nextExpectedDate: Day;
}

/** The merchant's monthly charge, or null when its charges do not repeat monthly. */
export function recurringCharge(
  merchant: string,
  charges: { day: Day; amount: number }[],
  today: Day,
): RecurringCharge | null {
  if (charges.length < RECURRING_MIN_CHARGES) return null;
  const sorted = [...charges].sort((a, b) => (a.day < b.day ? -1 : 1));
  const usual = median(sorted.map((c) => c.amount));
  const last = sorted[sorted.length - 1];
  const regular = sorted.every(({ day, amount }, i) => {
    const gap = i === 0 ? RECURRING_GAP_DAYS.min : daysBetween(sorted[i - 1].day, day);
    return (
      gap >= RECURRING_GAP_DAYS.min &&
      gap <= RECURRING_GAP_DAYS.max &&
      Math.abs(amount - usual) <= RECURRING_AMOUNT_TOLERANCE * usual
    );
  });
  if (!regular || daysBetween(last.day, today) > RECURRING_MAX_AGE_DAYS) return null;
  // The usual day survives a charge that a short month moved: 31, 28 → 31.
  const isMonthEnd = dayInMonth(last.day, 0, 31) === last.day;
  const days = (isMonthEnd ? sorted : [last]).map((c) => Number(c.day.slice(8)));
  return { merchant, amount: last.amount, nextExpectedDate: dayInMonth(last.day, 1, Math.max(...days)) };
}

/** Share of a card's limit in use. A credit balance uses nothing. */
export function cardUsePct(owed: number, limit: number): number | null {
  return percentOf(Math.max(0, owed), limit);
}
