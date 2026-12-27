import { Transaction } from '../models/transaction.model';
import { dayInMonth, dayOf, monthOf, monthRange, type InstantRange } from './calendar';

/**
 * Identity of a transaction being ingested, used to decide whether it should
 * inherit the recurring fixed-expense flag. `merchant` MUST already be the
 * normalised value that will be persisted, and `amount` the stored (non-negative)
 * magnitude, so the lookup matches existing rows exactly.
 */
export interface FixedExpenseCandidate {
  userId: string;
  category: string;
  amount: number;
  merchant: string;
  /** May arrive as a Date or an ISO string (Temporal payload serialization). */
  transactionDate: Date | string;
  /** The tenant's timezone: it decides which month the transaction is in. */
  timezone: string;
}

/** The calendar month immediately before `date`'s, in the timezone. */
export function previousMonthRange(date: Date, timezone: string): InstantRange {
  const { year, month } = monthOf(dayInMonth(dayOf(date, timezone), -1, 1));
  return monthRange(year, month, timezone);
}

/**
 * Whether a newly-ingested transaction should be auto-flagged as a fixed expense:
 * true when the user's previous calendar month already holds a transaction with
 * the same fixed-expense signature (category + amount + merchant) that is marked
 * `isFixedExpense`. Tenant-scoped by `userId`. Used by every ingestion path
 * (manual create and the pipeline store step) so the flag carries across months
 * without the user re-marking it.
 */
export async function findInheritedFixedExpense(c: FixedExpenseCandidate): Promise<boolean> {
  const date = c.transactionDate instanceof Date ? c.transactionDate : new Date(c.transactionDate);
  if (Number.isNaN(date.getTime())) return false;

  const match = await Transaction.exists({
    userId: c.userId,
    category: c.category,
    amount: c.amount,
    merchant: c.merchant,
    isFixedExpense: true,
    transactionDate: previousMonthRange(date, c.timezone),
  });
  return match != null;
}
