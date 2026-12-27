import { z } from 'zod';
import type { PaceStatus, RecurringCharge } from '../../../temporal-workflows/src/shared/insights';
import type { BalanceBasis } from '../../../temporal-workflows/src/shared/money';
import { ORDERED_DAYS_ISSUE, calendarDay, orderedDays } from '../http/schemas';
import type { OtherCurrencyDTO, TransactionDTO } from './transaction.types';

export const MAX_PERIOD_DAYS = 366;

export const InsightsQuery = z
  .object({ startDate: calendarDay.optional(), endDate: calendarDay.optional() })
  .refine(orderedDays, ORDERED_DAYS_ISSUE);

export type InsightsFilters = z.output<typeof InsightsQuery>;

/** The formulas and the null cases are in the raise-production-quality design.md. */
export interface InsightsSummaryDTO {
  period: { startDate: string; endDate: string; timezone: string; isCurrentMonth: boolean };
  /** The only currency the figures add up; the others are in `otherCurrencies`. */
  currency: string;
  cashFlow: {
    income: number;
    expenses: number;
    net: number;
    savingsRate: number | null;
    fixed: number;
    variable: number;
    count: number;
  };
  otherCurrencies: OtherCurrencyDTO[];
  comparison: {
    startDate: string;
    endDate: string;
    income: number;
    expenses: number;
    expensesChangePct: number | null;
  };
  categories: {
    category: string;
    spent: number;
    sharePct: number;
    previous: number;
    changePct: number | null;
    isUnusual: boolean;
  }[];
  topMerchants: { merchant: string; spent: number; count: number }[];
  daily: { date: string; income: number; expenses: number }[];
  /** Null outside the current month, or without a budget. */
  budget: {
    /** This and the next three are null when hidden from the requesting member. */
    total: number | null;
    spent: number;
    percentUsed: number | null;
    balance: number | null;
    balanceBasis: BalanceBasis | null;
    budgetHidden?: true;
  } | null;
  /** Null outside the current month, or when the budget is hidden. */
  forecast: {
    projectedExpenses: number | null;
    safeToSpendPerDay: number | null;
    reservedForFixed: number;
    daysLeft: number;
    status: PaceStatus;
  } | null;
  recurring: { monthlyTotal: number; items: RecurringCharge[] };
  upcoming: UpcomingPaymentDTO[];
  cards: {
    owed: number;
    limit: number;
    usePct: number | null;
    dueThisMonth: number;
    monthCosts: number;
  };
  recent: TransactionDTO[];
  unreadAlerts: number;
  needsReview: number;
}

export interface UpcomingPaymentDTO {
  /** A `card` payment settles purchases that already counted as expenses. */
  kind: 'fixed' | 'card';
  label: string;
  amount: number;
  /** Null when the usual day has passed without the expense. */
  dueDate: string | null;
  cardId: string | null;
}
