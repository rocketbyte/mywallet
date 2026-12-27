/** Pure rules of the recurring-transactions job, safe to import from workflows. */
import { dayInMonth, dayOf, monthDays, monthOf, type Day } from './calendar';

/**
 * The days of the previous month whose recurrent transactions are copied on `today`,
 * both included, or null when there are none. A transaction is copied on its own day
 * of the month; the last day of a shorter month also takes the days it does not have.
 */
export function recurringSourceDays(today: Day): { first: Day; last: Day } | null {
  const { year, month } = monthOf(today);
  const dayOfMonth = Number(today.slice(8));
  const previous = monthOf(dayInMonth(today, -1, 1));
  const previousMonth = monthDays(previous.year, previous.month);
  if (dayOfMonth > previousMonth.count) return null;

  const first = dayInMonth(today, -1, dayOfMonth);
  return { first, last: dayOfMonth === monthDays(year, month).count ? previousMonth.last : first };
}

/**
 * Deterministic idempotency key for a generated copy. Stored as the copy's
 * `emailId` so the existing unique `{ userId, emailId }` index guarantees at most
 * one copy per source transaction per target month — re-runs are no-ops.
 */
export function recurringDedupKey(sourceTransactionId: string, targetYearMonth: string): string {
  return `recurring:${sourceTransactionId}:${targetYearMonth}`;
}

export interface UserRecurringInput {
  userId: string;
  /** The day the copies are for. */
  targetDay: Day;
  /** The days of the previous month to copy, both included. */
  sourceDays: { first: Day; last: Day };
}

/** What the dispatcher sent before it used calendar days. A run queued then may still start. */
export interface OlderUserRecurringInput {
  userId: string;
  targetYearMonth: string;
  sourceStart: string;
  /** Exclusive. */
  sourceEnd: string;
}

export function inCalendarDays({ userId, targetYearMonth, sourceStart, sourceEnd }: OlderUserRecurringInput): UserRecurringInput {
  const last = new Date(Date.parse(sourceEnd) - 24 * 60 * 60 * 1_000);
  return {
    userId,
    targetDay: `${targetYearMonth}-01`,
    sourceDays: { first: dayOf(new Date(sourceStart), 'UTC'), last: dayOf(last, 'UTC') },
  };
}
