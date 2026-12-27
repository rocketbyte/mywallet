/**
 * The lookups the assistant may ask for. Each call to the model carries every
 * definition, so they are short, and a new one must answer what the others cannot.
 *
 * The tenant always comes from the server. The model's arguments pass the same
 * validation as the public endpoints.
 */
import type OpenAI from 'openai';
import { z } from 'zod';
import { Transaction } from '../../../../temporal-workflows/src/models';
import {
  SUPPORTED_CATEGORY_KEYS,
  isTransactionCategoryKey,
} from '../../../../temporal-workflows/src/shared/categories';
import { dayOf, monthOf } from '../../../../temporal-workflows/src/shared/calendar';
import { currencyOf, payableFigures } from '../../../../temporal-workflows/src/shared/figures';
import { countable, monthTotals, round2 } from '../../../../temporal-workflows/src/shared/money';
import { normalizeMerchant } from '../../../../temporal-workflows/src/shared/normalize-merchant';
import { today, type WalletSettings } from '../../../../temporal-workflows/src/shared/wallet-settings';
import { calendarDay } from '../../http/schemas';
import type { ProposedTransaction } from '../../types/chat.types';
import { InsightsQuery } from '../../types/insights.types';
import { CreateTransactionSchema, DayRangeQuery, TransactionListQuery } from '../../types/transaction.types';
import { BudgetService } from '../budget.service';
import { CreditCardService } from '../credit-card.service';
import { InsightsService } from '../insights.service';
import { dayFilter } from '../spending.service';
import { TransactionService } from '../transaction.service';

const budgets = new BudgetService();
const cards = new CreditCardService();
const insights = new InsightsService();
const transactions = new TransactionService();

/** What the model did wrong, in words it can act on. */
export class ToolInputError extends Error {}

export interface ToolContext {
  wallet: WalletSettings;
  /** What the user has written in this conversation. */
  userText: string;
}

type Tool = (context: ToolContext, args: Record<string, unknown>) => unknown;

const text = { type: 'string' };
const period = { startDate: text, endDate: text };
const direction = { type: 'string', enum: ['income', 'expense'] };

const define = (name: string, description: string, properties: object, required?: string[]) => ({
  type: 'function' as const,
  function: { name, description, parameters: { type: 'object', properties, ...(required && { required }) } },
});

const CHAT_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  define(
    'get_insights',
    'Totals of a period (default: this month) by category and merchant, change since the period before, savings rate, forecast, safe daily spending, monthly payments',
    period,
  ),
  define('query_transactions', 'Matching transactions, latest first, with totals', {
    ...period,
    category: text,
    merchantContains: text,
    type: direction,
    limit: { type: 'integer' },
  }),
  define(
    'get_spending_summary',
    'Totals of each group',
    { ...period, groupBy: { type: 'string', enum: ['day', 'merchant', 'category'] } },
    ['startDate', 'endDate'],
  ),
  define('get_budget', "This month's budget", {}),
  define('get_credit_cards', 'Card debts and due dates', {}),
  define(
    'propose_transaction',
    'Drafts what the user reports, for them to confirm. Not for questions',
    {
      type: direction,
      amount: { type: 'number' },
      merchant: text,
      category: { type: 'string', enum: SUPPORTED_CATEGORY_KEYS },
      date: text,
      note: text,
    },
    ['type', 'amount', 'merchant', 'category', 'date'],
  ),
];

export const PROPOSE = 'propose_transaction';

/** Only what the user wrote can be proposed, so without an amount there is nothing to propose. */
export function toolsFor(userText: string): OpenAI.Chat.Completions.ChatCompletionTool[] {
  if (payableFigures(userText).length > 0) return CHAT_TOOLS;
  return CHAT_TOOLS.filter((tool) => tool.type !== 'function' || tool.function.name !== PROPOSE);
}

export const TOOL_EXECUTORS: Record<string, Tool> = {
  async query_transactions({ wallet }, args) {
    const { merchantContains, limit, ...filters } = args;
    if (filters.category !== undefined && !isTransactionCategoryKey(filters.category)) {
      throw new ToolInputError(`category must be one of ${SUPPORTED_CATEGORY_KEYS.join(', ')}`);
    }
    const query = parse(TransactionListQuery, {
      ...filters,
      search: merchantContains,
      limit: Math.min(20, Math.max(1, Math.trunc(Number(limit)) || 10)),
    });
    const { transactions: rows, totals, pagination } = await transactions.list(wallet.userId, query);
    if (pagination.total === 0) return { noData: true };
    return {
      totals,
      transactions: rows.map((row) => ({
        date: dayOf(row.transactionDate, wallet.timezone),
        merchant: row.merchant,
        amount: Math.abs(row.amount),
        ...(row.currency !== wallet.currency && { currency: row.currency }),
        category: row.category,
        // A payment of a card settles its debt: it is neither income nor expense.
        type: row.cardRole === 'payment' ? 'card_payment' : row.isIncome ? 'income' : 'expense',
        note: row.note || undefined,
      })),
      ...(pagination.hasMore && { leftOut: pagination.total - rows.length }),
    };
  },

  async get_spending_summary({ wallet }, args) {
    const { startDate, endDate } = parse(DayRangeQuery, args);
    if (!startDate || !endDate) throw new ToolInputError('startDate and endDate are required');
    const byDay = { $dateToString: { format: '%Y-%m-%d', date: '$transactionDate', timezone: wallet.timezone } };
    const groupBy = args.groupBy === 'merchant' || args.groupBy === 'day' ? args.groupBy : 'category';
    const key = groupBy === 'merchant' ? '$merchant' : groupBy === 'day' ? byDay : '$category';
    const sumOf = (type: string) => ({ $sum: { $cond: [{ $eq: ['$transactionType', type] }, '$amount', 0] } });
    const rows = await Transaction.aggregate<{ _id: string; income: number; expenses: number; count: number }>([
      { $match: { ...countable(wallet), transactionDate: dayFilter(startDate, endDate, wallet.timezone) } },
      { $group: { _id: key, income: sumOf('credit'), expenses: sumOf('debit'), count: { $sum: 1 } } },
      { $sort: groupBy === 'day' ? { _id: 1 } : { expenses: -1, _id: 1 } },
    ]);
    if (rows.length === 0) return { noData: true };
    const total = (field: 'income' | 'expenses') => round2(rows.reduce((sum, row) => sum + row[field], 0));
    return {
      income: total('income'),
      expenses: total('expenses'),
      net: round2(total('income') - total('expenses')),
      groups: rows.map(({ _id, income, expenses, count }) => ({
        [groupBy]: _id,
        income: round2(income) || undefined,
        expenses: round2(expenses) || undefined,
        count,
      })),
    };
  },

  async get_budget({ wallet }) {
    const budget = await budgets.getCurrent(wallet.userId);
    if (!budget) {
      const { year, month } = monthOf(today(wallet));
      const { expenses } = await monthTotals(wallet, year, month);
      return { monthlyLimit: null, spentThisMonth: expenses };
    }
    return {
      monthlyLimit: budget.totalBudget,
      spentThisMonth: budget.totalSpent,
      // Left of the limit, or of the income when that is higher.
      remaining: budget.balance,
      balanceBasis: budget.balanceBasis,
      cardCosts: budget.cardCosts || undefined,
    };
  },

  async get_insights({ wallet }, args) {
    const summary = await insights.getSummary(wallet.userId, parse(InsightsQuery, args));
    const { period: dates, cashFlow, comparison, budget, forecast } = summary;
    const range = `${dates.startDate} to ${dates.endDate}`;
    if (cashFlow.count === 0) return { period: range, noData: true };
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
      budget: budget ? { limit: budget.total, usedPct: budget.percentUsed } : undefined,
      forecast: forecast
        ? { spentByMonthEnd: forecast.projectedExpenses, safeToSpendPerDay: forecast.safeToSpendPerDay }
        : undefined,
      monthlyPayments: some(summary.recurring.items.map(({ merchant, amount }) => ({ merchant, amount }))),
      upcoming: some(summary.upcoming.map(({ label, amount, dueDate }) => ({ label, amount, dueDate }))),
      otherCurrencies: some(summary.otherCurrencies),
    };
  },

  async get_credit_cards({ wallet }) {
    const list = await cards.list(wallet.userId);
    if (list.length === 0) return { noData: true };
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

  /** Stores nothing: the app saves the draft when the user confirms it. */
  [PROPOSE]({ wallet, userText }, args): ProposedTransaction {
    const { type, date, amount, merchant, category, note } = args;
    const draft = parse(ProposalSchema, {
      transactionDate: date,
      transactionType: type === 'income' ? 'credit' : type === 'expense' ? 'debit' : type,
      merchant: normalizeMerchant(typeof merchant === 'string' ? merchant : undefined),
      amount: Math.abs(Number(amount)),
      category,
      currency: currencyOf(userText, Math.abs(Number(amount)), wallet.currency) ?? wallet.currency,
      note: note || undefined,
      source: 'chat',
    });
    const wrote = payableFigures(userText).some(({ values }) => values.some((value) => Math.abs(value - draft.amount) < 0.005));
    if (!wrote) {
      throw new ToolInputError('The user did not write that amount. Ask them for it');
    }
    return draft;
  },
};

/** A new transaction with nothing left to fill in. */
const ProposalSchema = CreateTransactionSchema.extend({
  transactionDate: calendarDay,
  transactionType: CreateTransactionSchema.shape.transactionType.unwrap(),
  amount: z.number().positive().pipe(CreateTransactionSchema.shape.amount),
  currency: CreateTransactionSchema.shape.currency.unwrap(),
  source: z.literal('chat'),
});

function some<T>(rows: T[]): T[] | undefined {
  return rows.length > 0 ? rows : undefined;
}

function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const { success, data, error } = schema.safeParse(input);
  if (success) return data;
  throw new ToolInputError(error.issues.map(({ path, message }) => `${path.join('.')} ${message}`).join('; '));
}
