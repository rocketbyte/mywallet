/**
 * Daily-analysis toolset (Layer 3 — Interface Adapters)
 *
 * Read-only tools the model may call while writing the daily check-in. Every
 * handler reads the tenant from the injected scope — never from model args —
 * and returns bounded result sets so a chatty model cannot blow the prompt up.
 */
import { Transaction, type TransactionInterface } from '../../../models/transaction.model';
import { monthBudgetFigures } from '../../../shared/budget-limit';
import { daysRange } from '../../../shared/calendar';
import { escapeRegex } from '../../../shared/escape-regex';
import { countable } from '../../../shared/money';
import { walletSettings } from '../../../shared/wallet-settings';
import { TransactionAnalysis } from '../../../models/transaction-analysis.model';
import { AnalysisToolInterface } from '../../../application/interfaces/analysis/financial-analyzer.interface';
import { ANALYSIS_PRIOR_SUMMARIES } from '../../../shared/constants';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clampLimit(value: unknown, fallback: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

type ToolRow = Pick<
  TransactionInterface,
  'merchant' | 'amount' | 'transactionType' | 'category' | 'transactionDate'
>;

function toToolRow({ merchant, amount, transactionType, category, transactionDate }: ToolRow) {
  return {
    merchant,
    amount: Math.abs(amount),
    transactionType,
    category,
    transactionDate: transactionDate.toISOString(),
  };
}

export function createDailyAnalysisTools(): AnalysisToolInterface[] {
  return [
    {
      definition: {
        name: 'getTransactionsForDay',
        description: "Returns the tenant's transactions for one day (merchant, amount, type, category, date).",
        parameters: {
          type: 'object',
          properties: {
            date: { type: 'string', description: 'Day to fetch, formatted YYYY-MM-DD.' },
          },
          required: ['date'],
        },
      },
      async execute(args, scope) {
        const day = typeof args.date === 'string' ? args.date : '';
        if (!ISO_DATE_RE.test(day) || Number.isNaN(Date.parse(day))) return { error: 'date must be YYYY-MM-DD' };
        const wallet = await walletSettings(scope.userId);
        const rows = await Transaction.find({
          ...countable(wallet),
          transactionDate: daysRange(day, day, wallet.timezone),
        })
          .sort({ transactionDate: 1 })
          .limit(50)
          .select({ merchant: 1, amount: 1, transactionType: 1, category: 1, transactionDate: 1 })
          .lean();
        return rows.map(toToolRow);
      },
    },
    {
      definition: {
        name: 'getMerchantHistory',
        description: 'Returns the tenant\'s most recent charges for one merchant — use it to judge whether an amount is unusual or a charge looks duplicated.',
        parameters: {
          type: 'object',
          properties: {
            merchant: { type: 'string', description: 'Merchant name to look up (case-insensitive exact match).' },
            limit: { type: 'integer', description: 'Max rows to return (default 10, max 25).' },
          },
          required: ['merchant'],
        },
      },
      async execute(args, scope) {
        const merchant = typeof args.merchant === 'string' ? args.merchant.trim() : '';
        if (!merchant) return { error: 'merchant is required' };
        const rows = await Transaction.find({
          ...countable(await walletSettings(scope.userId)),
          merchant: { $regex: `^${escapeRegex(merchant)}$`, $options: 'i' },
        })
          .sort({ transactionDate: -1 })
          .limit(clampLimit(args.limit, 10, 25))
          .select({ merchant: 1, amount: 1, transactionType: 1, category: 1, transactionDate: 1 })
          .lean();
        return rows.map(toToolRow);
      },
    },
    {
      definition: {
        name: 'getPriorDailySummaries',
        description: "Returns the tenant's most recent prior daily analysis short summaries, oldest first — trend context.",
        parameters: {
          type: 'object',
          properties: {
            limit: { type: 'integer', description: `Max summaries (default ${ANALYSIS_PRIOR_SUMMARIES}, max 14).` },
          },
        },
      },
      async execute(args, scope) {
        const docs = await TransactionAnalysis.find({ userId: scope.userId })
          .sort({ analysisDate: -1 })
          .limit(clampLimit(args.limit, ANALYSIS_PRIOR_SUMMARIES, 14))
          .select({ summary: 1, analysisDate: 1 })
          .lean();
        return docs
          .filter((d) => d.summary)
          .map((d) => ({ date: d.analysisDate.toISOString().slice(0, 10), summary: d.summary }))
          .reverse();
      },
    },
    {
      definition: {
        name: 'getBudgetSnapshot',
        description: "Returns the tenant's budget for one calendar month (total budget, spent, percent used).",
        parameters: {
          type: 'object',
          properties: {
            year: { type: 'integer', description: 'Calendar year, e.g. 2026.' },
            month: { type: 'integer', description: 'Calendar month 1-12.' },
          },
          required: ['year', 'month'],
        },
      },
      async execute(args, scope) {
        const year = Number(args.year);
        const month = Number(args.month);
        if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
          return { error: 'year and month (1-12) are required' };
        }
        return monthBudgetFigures(await walletSettings(scope.userId), year, month);
      },
    },
  ];
}
