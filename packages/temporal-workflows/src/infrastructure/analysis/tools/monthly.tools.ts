/**
 * Monthly-analysis toolset (Layer 3 — Interface Adapters)
 *
 * Deliberately narrower than the daily toolset: the monthly note derives from
 * daily summaries and pre-aggregated numbers, never raw transaction rows —
 * that requirement (and token discipline) is enforced here by simply not
 * offering a raw-transaction tool. All handlers are read-only and read the
 * tenant from the injected scope only.
 */
import { monthBudgetFigures } from '../../../shared/budget-limit';
import { monthDays, monthRange } from '../../../shared/calendar';
import { categoryTotals, monthTotals, round2 } from '../../../shared/money';
import { walletSettings } from '../../../shared/wallet-settings';
import { TransactionAnalysis } from '../../../models/transaction-analysis.model';
import { AnalysisToolInterface } from '../../../application/interfaces/analysis/financial-analyzer.interface';
import { MONTHLY_MAX_DAILY_SUMMARIES } from '../../../shared/constants';

function validYearMonth(args: Record<string, unknown>): { year: number; month: number } | null {
  const year = Number(args.year);
  const month = Number(args.month);
  if (!Number.isInteger(year) || year < 1970 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}

export function createMonthlyAnalysisTools(): AnalysisToolInterface[] {
  return [
    {
      definition: {
        name: 'getDailySummariesForMonth',
        description: "Returns the tenant's daily analysis short summaries for one calendar month, oldest first.",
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
        const ym = validYearMonth(args);
        if (!ym) return { error: 'year and month (1-12) are required' };
        const { first, last } = monthDays(ym.year, ym.month);
        const docs = await TransactionAnalysis.find({
          userId: scope.userId,
          analysisDate: { $gte: new Date(first), $lte: new Date(last) },
        })
          .sort({ analysisDate: 1 })
          .limit(MONTHLY_MAX_DAILY_SUMMARIES)
          .select({ summary: 1, analysisDate: 1 })
          .lean();
        return docs
          .filter((d) => d.summary)
          .map((d) => ({ date: d.analysisDate.toISOString().slice(0, 10), summary: d.summary }));
      },
    },
    {
      definition: {
        name: 'getMonthTotals',
        description: "Returns the tenant's pre-aggregated income, expenses, and net for one calendar month — use it for month-over-month comparison.",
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
        const ym = validYearMonth(args);
        if (!ym) return { error: 'year and month (1-12) are required' };
        const { income, expenses } = await monthTotals(await walletSettings(scope.userId), ym.year, ym.month);
        return { income, expenses, net: round2(income - expenses) };
      },
    },
    {
      definition: {
        name: 'getCategoryTotalsForMonth',
        description: "Returns the tenant's pre-aggregated expense totals per category for one calendar month, biggest first — use it to name spending drivers and budget variance.",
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
        const ym = validYearMonth(args);
        if (!ym) return { error: 'year and month (1-12) are required' };
        const wallet = await walletSettings(scope.userId);
        return (await categoryTotals(wallet, monthRange(ym.year, ym.month, wallet.timezone))).slice(0, 20);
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
        const ym = validYearMonth(args);
        if (!ym) return { error: 'year and month (1-12) are required' };
        return monthBudgetFigures(await walletSettings(scope.userId), ym.year, ym.month);
      },
    },
  ];
}
