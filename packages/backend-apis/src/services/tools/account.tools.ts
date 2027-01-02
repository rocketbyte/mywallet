/** Tools over figures the app already shows. They only choose which of them to return. */
import { z } from 'zod';
import type { BudgetDTO } from '../../types/budget.types';
import type { CreditCardDTO } from '../../types/credit-card.types';
import { calendarDay } from '../../http/schemas';
import type { InsightsFilters, InsightsSummaryDTO } from '../../types/insights.types';
import type { Wallet } from '../../queries/transaction-queries';
import { ToolInputError, defineTool, type Tool } from './define-tool';

export interface InsightsReader {
  getSummary(userId: string, filters: InsightsFilters, options: { budgetHidden: boolean }): Promise<InsightsSummaryDTO>;
}
export interface BudgetReader {
  getCurrent(userId: string): Promise<BudgetDTO | null>;
  /** Spent in the current month. */
  spentThisMonth(wallet: Wallet): Promise<number>;
}
export interface CardReader {
  list(userId: string): Promise<CreditCardDTO[]>;
}

const text = z.string();
const number = z.number();
const noData = z.literal(true).optional();

export const insightsOutput = z.strictObject({
  period: text,
  noData,
  income: number.optional(),
  expenses: number.optional(),
  net: number.optional(),
  savingsRatePct: number.optional(),
  before: z.strictObject({ period: text, expenses: number, expensesChangePct: number.optional() }).optional(),
  categories: z.array(z.strictObject({ category: text, spent: number, before: number.nullish(), isUnusual: z.literal(true).optional() })).optional(),
  merchants: z.array(z.strictObject({ merchant: text, spent: number })).optional(),
  budget: z.strictObject({ limit: number, usedPct: number.nullish() }).optional(),
  forecast: z.strictObject({ spentByMonthEnd: number.nullish(), safeToSpendPerDay: number.nullish() }).optional(),
  monthlyPayments: z.array(z.strictObject({ merchant: text, amount: number })).optional(),
  upcoming: z.array(z.strictObject({ label: text, amount: number, dueDate: text.nullable() })).optional(),
  otherCurrencies: z.array(z.strictObject({ currency: text, income: number, expenses: number, count: number })).optional(),
});

export const getInsights = (insights: InsightsReader): Tool =>
  defineTool({
    name: 'get_insights',
    description: 'How a period is going (default: this month): savings rate, forecast, safe daily spending, unusual categories, monthly and upcoming payments',
    input: z.strictObject({ startDate: calendarDay.optional(), endDate: calendarDay.optional() }),
    output: insightsOutput,
    async run({ wallet, canSeeBudget }, { startDate, endDate }) {
      if (startDate && endDate && startDate > endDate) throw new ToolInputError('endDate must not be before startDate');
      const summary = await insights.getSummary(wallet.userId, { startDate, endDate }, { budgetHidden: !canSeeBudget });
      const { period, cashFlow, comparison, budget, forecast } = summary;
      const range = `${period.startDate} to ${period.endDate}`;
      if (cashFlow.count === 0) return { period: range, noData: true as const };
      return {
        period: range,
        income: cashFlow.income,
        expenses: cashFlow.expenses,
        net: cashFlow.net,
        savingsRatePct: cashFlow.savingsRate ?? undefined,
        before: {
          period: `${comparison.startDate} to ${comparison.endDate}`,
          expenses: comparison.expenses,
          expensesChangePct: comparison.expensesChangePct ?? undefined,
        },
        categories: summary.categories.map(({ category, spent, previous, isUnusual }) => ({
          category,
          spent,
          before: previous,
          isUnusual: isUnusual || undefined,
        })),
        merchants: summary.topMerchants.map(({ merchant, spent }) => ({ merchant, spent })),
        budget: budget?.total != null ? { limit: budget.total, usedPct: budget.percentUsed } : undefined,
        forecast: forecast
          ? { spentByMonthEnd: forecast.projectedExpenses, safeToSpendPerDay: forecast.safeToSpendPerDay }
          : undefined,
        monthlyPayments: some(summary.recurring.items.map(({ merchant, amount }) => ({ merchant, amount }))),
        upcoming: some(summary.upcoming.map(({ label, amount, dueDate }) => ({ label, amount, dueDate }))),
        otherCurrencies: some(summary.otherCurrencies.map(({ currency, income, expenses, count }) => ({ currency, income, expenses, count }))),
      };
    },
  });

export const budgetOutput = z.strictObject({
  monthlyLimit: number.nullish(),
  spentThisMonth: number.nullish(),
  /** Left of the limit, or of the income when that is higher. */
  remaining: number.nullish(),
  balanceBasis: text.nullish(),
  cardCosts: number.optional(),
});

export const getBudget = (budgets: BudgetReader): Tool =>
  defineTool({
    name: 'get_budget',
    description: "This month's budget",
    input: z.strictObject({}),
    output: budgetOutput,
    async run({ wallet, canSeeBudget }) {
      if (!canSeeBudget) throw new ToolInputError('The owner of this wallet does not share its budget');
      const budget = await budgets.getCurrent(wallet.userId);
      if (!budget) return { monthlyLimit: null, spentThisMonth: await budgets.spentThisMonth(wallet) };
      return {
        monthlyLimit: budget.totalBudget,
        spentThisMonth: budget.totalSpent,
        remaining: budget.balance,
        balanceBasis: budget.balanceBasis,
        cardCosts: budget.cardCosts || undefined,
      };
    },
  });

export const cardsOutput = z.strictObject({
  noData,
  cards: z
    .array(
      z.strictObject({
        name: text,
        owed: number,
        limit: number,
        available: number,
        dueDate: text.nullish(),
        payToAvoidInterest: number,
        minimumPayment: number,
        isOverdue: z.literal(true).optional(),
      }),
    )
    .optional(),
});

export const getCreditCards = (cards: CardReader): Tool =>
  defineTool({
    name: 'get_credit_cards',
    description: 'Card debts and due dates',
    input: z.strictObject({}),
    output: cardsOutput,
    async run({ wallet }) {
      const list = await cards.list(wallet.userId);
      if (list.length === 0) return { noData: true as const };
      return {
        cards: list.map(({ name, creditLimit, status: { balance, statement, availableCredit } }) => ({
          name,
          owed: balance.total,
          limit: creditLimit,
          available: availableCredit,
          dueDate: statement.dueDate,
          payToAvoidInterest: statement.remaining.total,
          minimumPayment: statement.remainingMinimum,
          isOverdue: statement.isOverdue || undefined,
        })),
      };
    },
  });

function some<T>(rows: T[]): T[] | undefined {
  return rows.length > 0 ? rows : undefined;
}
