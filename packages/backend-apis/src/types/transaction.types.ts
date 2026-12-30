import { z } from 'zod';
import { CARD_ROLES, type CardRole } from '../../../temporal-workflows/src/models/transaction.model';
import {
  TRANSACTION_SOURCES,
  TRANSACTION_TYPES,
  isTransactionCategoryKey,
} from '../../../temporal-workflows/src/shared/categories';
import {
  MAX_AMOUNT,
  ORDERED_DAYS_ISSUE,
  calendarDay,
  currencyCode,
  instant,
  objectId,
  orderedDays,
  pagination,
  queryBoolean,
} from '../http/schemas';
import type { PaceStatus } from '../../../temporal-workflows/src/shared/insights';
import { looksLikeCardNumber } from '../utils/sensitive-data';

export interface TransactionDTO {
  id: string;
  userId: string;
  /** UTC ISO 8601 instant. Clients format in their own timezone. */
  transactionDate: string;
  merchant: string;
  amount: number;
  currency: string;
  category: string;
  source: string;
  account?: string;
  note?: string;
  isIncome: boolean;
  /** User-marked recurring fixed expense (e.g. rent, a subscription). */
  isFixedExpense: boolean;
  /** User-marked recurrent transaction, re-created monthly by the recurring job. */
  isRecurrent: boolean;
  /** The credit card this transaction belongs to. */
  creditCardId?: string;
  /** `payment` settles the card's debt and is neither income nor expense. */
  cardRole?: CardRole;
  aiConfidence?: number;
  /** The extraction was uncertain. Any edit, or `needsReview: false`, clears it. */
  needsReview: boolean;
  createdAt: Date;
}

/** The first and last day of a range, both included. */
const dayRange = { startDate: calendarDay.optional(), endDate: calendarDay.optional() };

/** `category=food&category=health` or `category=food,health`; `all` means no filter. */
const categories = z
  .union([z.string().max(1000), z.array(z.string().max(60)).max(50)])
  .transform((value) => (Array.isArray(value) ? value : value.split(',')).map((c) => c.trim()).filter(Boolean))
  .transform((keys) => (keys.includes('all') ? [] : keys));

const amountLimit = z.coerce.number().min(0).max(MAX_AMOUNT);

export const TransactionListQuery = z
  .object({
    ...pagination(),
    ...dayRange,
    type: z.enum(['income', 'expense', 'card_payment']).optional(),
    category: categories.optional(),
    minAmount: amountLimit.optional(),
    maxAmount: amountLimit.optional(),
    creditCardId: objectId.optional(),
    paidWith: z.enum(['card', 'other']).optional(),
    currency: currencyCode.optional(),
    source: z.enum(TRANSACTION_SOURCES).optional(),
    needsReview: queryBoolean.optional(),
    sort: z.enum(['date', '-date', 'amount', '-amount']).optional(),
    search: z.string().trim().max(200).optional(),
    isFixedExpense: queryBoolean.optional(),
    isRecurrent: queryBoolean.optional(),
  })
  .refine(orderedDays, ORDERED_DAYS_ISSUE)
  .refine((q) => q.minAmount === undefined || q.maxAmount === undefined || q.minAmount <= q.maxAmount, {
    path: ['maxAmount'],
    message: 'must not be below minAmount',
  });

export type TransactionFilters = z.output<typeof TransactionListQuery>;

export const DayRangeQuery = z.object(dayRange).refine(orderedDays, ORDERED_DAYS_ISSUE);

export type BalanceFilters = z.output<typeof DayRangeQuery>;

/** Per-category expense (debit) total over the balance's date range. */
export interface CategorySpendDTO {
  category: string;
  spent: number;
}

/** Totals in a currency that is not the tenant's. */
export interface OtherCurrencyDTO {
  currency: string;
  income: number;
  expenses: number;
  count: number;
}

/** What a filtered list adds up to, in one currency. */
export interface TransactionTotalsDTO extends OtherCurrencyDTO {
  net: number;
}

export interface BalanceDTO {
  /** The tenant's currency: the only one the figures below add up. */
  currency: string;
  otherCurrencies: OtherCurrencyDTO[];
  credits: number;
  debits: number;
  balance: number;
  count: number;
  /**
   * Debit totals grouped by category over the same range, sorted by spend desc.
   * Sums to `debits`, so a client can render a category breakdown that matches
   * the balance total without re-aggregating (or capping) rows itself.
   */
  byCategory: CategorySpendDTO[];
  /**
   * Sum of debit transactions in the range that are NOT flagged `isFixedExpense`
   * — the period's variable/discretionary spend. Powers the dashboard's daily
   * average. Non-negative magnitude; `0` when none.
   */
  variableExpenses: number;
  startDate?: string;
  endDate?: string;
}

/**
 * Backend-computed spending pace for a period — powers the dashboard's
 * "Projected" figure and the colour of the daily-average. See the change's
 * design.md for the model.
 */
export interface SpendingPaceDTO {
  /** Variable (non-fixed) spend ÷ days elapsed. */
  dailyAverage: number;
  /** Sustainable daily rate = variableBudget ÷ daysInMonth. Null when budget values are hidden from the requesting member. */
  expectedDailyAverage: number | null;
  /**
   * Every expense expected by the end of the month, fixed ones included. Null in
   * the first days of a tenant's first month, when it is too early to tell.
   */
  projectedExpenses: number | null;
  /** Budget available for variable spend = max(0, budget − recurring fixed-expense total). Null when budget values are hidden from the requesting member. */
  variableBudget: number | null;
  /**
   * Signed budget variance: how far the daily average is over (+) or under (−)
   * the expected daily average, as a whole-number percent. `null` when there is
   * no target (no budget / zero variable budget).
   */
  variancePct: number | null;
  /** The budget's balance minus `reservedForFixed`, never below 0; null without a budget or income. */
  safeToSpendRemaining: number | null;
  /**
   * `safeToSpendRemaining` ÷ the days left in the month, today included.
   */
  safeToSpendPerDay: number | null;
  /**
   * Fixed costs still due this month (recurring commitment minus the fixed
   * already posted in range) — the amount pending to pay. Budget-independent;
   * `0` when nothing is pending.
   */
  reservedForFixed: number;
  /** The projected variable spending against the variable budget. */
  status: PaceStatus;
  daysElapsed: number;
  daysInMonth: number;
  /** True when budget-derived fields were masked for a member of this wallet. */
  budgetHidden?: boolean;
}

/**
 * Recurring fixed-expense summary — a rolling view of the user's committed costs,
 * deliberately a separate resource from the range-scoped balance.
 */
export interface FixedExpensesSummaryDTO {
  /**
   * Sum over distinct fixed-expense signatures (category+amount+merchant) of
   * `isFixedExpense` debits across the previous and current calendar month, each
   * counted once. Non-negative; `0` when none.
   */
  total: number;
}

/** Card numbers are never stored (PCI DSS), wherever a client puts one. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !looksLikeCardNumber(value), {
      message: 'Never send a full card number. Use only its last four digits',
    });

const transactionFields = z.object({
  /** An ISO 8601 instant. Without an offset it is in the tenant's timezone. */
  transactionDate: instant,
  merchant: text(200).pipe(z.string().min(1, 'is required')),
  /** Either sign: the direction comes from `transactionType`. */
  amount: z.number().min(-MAX_AMOUNT).max(MAX_AMOUNT),
  category: z.string().refine(isTransactionCategoryKey, 'must be one of the supported category keys'),
  currency: currencyCode.optional(),
  subcategory: text(60).nullish(),
  /**
   * Transaction direction. Preferred over the legacy `isIncome` boolean; when
   * both are present, `transactionType` wins.
   */
  transactionType: z.enum(TRANSACTION_TYPES).optional(),
  source: z.enum(TRANSACTION_SOURCES).optional(),
  account: text(60).nullish(),
  note: text(1000).nullish(),
  /**
   * Marks the transaction as a recurring fixed expense. On update this is
   * propagated to every transaction sharing the same category/amount/merchant.
   */
  isFixedExpense: z.boolean().optional(),
  /** Marks the transaction recurrent (re-created monthly by the recurring job). */
  isRecurrent: z.boolean().optional(),
  /** One of the tenant's cards; `null` removes the link and the payment mark. */
  creditCardId: z.string().max(60).nullish(),
  /** Defaults to `purchase` on a linked transaction. */
  cardRole: z.enum(CARD_ROLES).nullish(),
  /** @deprecated Use `transactionType`. Retained for backward compatibility. */
  isIncome: z.boolean().optional(),
});

export const CreateTransactionSchema = transactionFields;
export const UpdateTransactionSchema = transactionFields.partial().extend({
  /** Confirms the transaction as it is. Any other change confirms it too. */
  needsReview: z.literal(false).optional(),
});

export type CreateTransactionInput = z.output<typeof CreateTransactionSchema>;
export type UpdateTransactionInput = z.output<typeof UpdateTransactionSchema>;

export interface SupportedCategoryDTO {
  key: string;
  label: string;
}
