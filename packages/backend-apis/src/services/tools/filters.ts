/** What both transaction tools take and say about the question they answered. */
import { z } from 'zod';
import { SUPPORTED_CATEGORY_KEYS, TRANSACTION_SOURCES } from '../../../../temporal-workflows/src/shared/categories';
import { dayOf, type Day } from '../../../../temporal-workflows/src/shared/calendar';
import { MAX_AMOUNT, calendarDay, currencyCode } from '../../http/schemas';
import type { TransactionFilter, Wallet } from '../../queries/transaction-queries';

const amount = z.number().min(0).max(MAX_AMOUNT);
const words = z.string().trim().min(1).max(100);
/** People say "el Bravo" and "the Apple Store"; a bank does not. What is left still has to be contained in the name. */
const withoutArticle = (name: string) => name.replace(/^(?:el|la|los|las|the)\s+(?=.{3})/i, '');

export const filterFields = {
  startDate: calendarDay.optional(),
  endDate: calendarDay.optional(),
  type: z.enum(['income', 'expense', 'card_payment']).optional(),
  categories: z.array(z.enum(SUPPORTED_CATEGORY_KEYS as [string, ...string[]])).min(1).max(20).optional(),
  merchant: words.transform(withoutArticle).optional(),
  text: words.describe('In merchant or note').optional(),
  minAmount: amount.optional(),
  maxAmount: amount.optional(),
  currency: currencyCode.optional(),
  source: z.enum(TRANSACTION_SOURCES).optional(),
  paidWith: z.enum(['card', 'other']).optional(),
  isFixed: z.boolean().optional(),
  needsReview: z.boolean().optional(),
};

/** Says which question was answered, so that a person can notice that it was another one. */
export const basisSchema = z.strictObject({
  period: z.string(),
  asOf: z.string(),
  timezone: z.string(),
  currency: z.string(),
  type: z.string(),
  filters: z.record(z.string(), z.unknown()).optional(),
});

export const todayIn = ({ timezone }: Wallet): Day => dayOf(new Date(), timezone);

export function basisOf(wallet: Wallet, filter: TransactionFilter): z.input<typeof basisSchema> {
  const { startDate, endDate, type, currency, ...rest } = filter;
  const filters = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined));
  return {
    period: periodText(startDate, endDate),
    asOf: todayIn(wallet),
    timezone: wallet.timezone,
    currency: currency ?? wallet.currency,
    type: type ?? 'income and expense',
    filters: orNothing(filters),
  };
}

export function periodText(startDate?: Day, endDate?: Day): string {
  if (startDate && endDate) return `${startDate} to ${endDate}`;
  if (startDate) return `since ${startDate}`;
  return endDate ? `until ${endDate}` : 'everything recorded';
}

/** The days a text of `periodText` is about. */
export function daysOfPeriod(text: string): { startDate?: Day; endDate?: Day } {
  const [first, last] = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return text.startsWith('until') ? { endDate: first } : { startDate: first, endDate: last };
}

/** An empty list, an empty object and a zero that says nothing are left out. */
export function orNothing<T extends object | number>(value: T | null): T | undefined {
  if (value === null || value === 0) return undefined;
  return typeof value === 'object' && Object.keys(value).length === 0 ? undefined : value;
}
