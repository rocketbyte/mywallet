/** Finds what deserves the user's attention in a day's transactions. Pure. */
import { median } from './insights';

export type AnomalyKind = 'possible_duplicate' | 'large_amount' | 'new_merchant';

export interface Anomaly {
  kind: AnomalyKind;
  merchant: string;
  amount: number;
  /** What the merchant usually charges; only for `large_amount`. */
  usual?: number;
}

const DUPLICATE_WINDOW_MS = 10 * 60_000;
const LARGE_RATIO = 3;

interface Charge {
  merchant: string;
  amount: number;
  transactionType: 'debit' | 'credit';
  transactionDate: string;
}

/**
 * `history` holds the earlier charges of each merchant of the day; a merchant without
 * any is new. Duplicates come first: they are the ones the user can still act on.
 */
export function findAnomalies(charges: Charge[], history: Map<string, number[]>): Anomaly[] {
  const expenses = charges
    .filter((c) => c.transactionType === 'debit')
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
  const duplicates: Anomaly[] = [];
  const large: Anomaly[] = [];
  const isNew = new Map<string, Anomaly>();

  expenses.forEach(({ merchant, amount, transactionDate }, i) => {
    const isRepeated = expenses.slice(0, i).some(
      (earlier) =>
        earlier.merchant === merchant &&
        earlier.amount === amount &&
        Date.parse(transactionDate) - Date.parse(earlier.transactionDate) <= DUPLICATE_WINDOW_MS,
    );
    if (isRepeated) duplicates.push({ kind: 'possible_duplicate', merchant, amount });

    const past = history.get(merchant) ?? [];
    if (past.length === 0) {
      if (!isNew.has(merchant)) isNew.set(merchant, { kind: 'new_merchant', merchant, amount });
      return;
    }
    const usual = median(past);
    if (amount > LARGE_RATIO * usual) large.push({ kind: 'large_amount', merchant, amount, usual });
  });
  return [...duplicates, ...large, ...isNew.values()];
}
