/**
 * Monthly Financial Note Activities (Layer 3 — Interface Adapters)
 *
 * Three activities driving `monthlyFinancialNoteWorkflow`:
 *
 *   aggregateMonthlyContext  — read-only DB work: month numeric totals,
 *                              balance, budget snapshot, the month's daily
 *                              short summaries, the prior month's note, a
 *                              stable sourceHash, and the existing row (if any)
 *                              so the workflow can skip an unchanged month.
 *   analyzeMonthlyContext    — delegates to the 'monthly' analyzer strategy
 *                              producing { note }. Skipped by the workflow
 *                              when the month is unchanged.
 *   persistMonthlyAnalysis   — upsert one MonthlyAnalysis row keyed by
 *                              (userId, year, month).
 *
 * Token discipline: the model only ever sees compact text it already produced
 * (the daily summaries) plus a single numeric block and one prior-month note.
 * It never receives raw transactions or daily full summaries. Numbers come
 * from DB aggregation, not the model.
 */
import { Context } from '@temporalio/activity';
import { DependencyContainer } from 'tsyringe';
import { createHash } from 'node:crypto';

import { TransactionAnalysis } from '../../../models/transaction-analysis.model';
import { MonthlyAnalysis } from '../../../models/monthly-analysis.model';
import { FinancialAnalyzerRegistry } from '../../../application/interfaces/analysis/financial-analyzer.interface';
import { PipelineStepRepositoryInterface } from '../../../application/interfaces/repositories/pipeline-step-repository.interface';
import {
  MonthlyAnalysisAIResult,
  MonthlyAnalysisContext,
  MonthlyAnalysisBudgetSnapshot,
  PersistMonthlyAnalysisInput,
  PersistMonthlyAnalysisResult,
} from '../../../shared/types';
import {
  PIPELINE_STEP_KEYS,
  MONTHLY_MAX_DAILY_SUMMARIES,
} from '../../../shared/constants';
import { resolveAnalysisLanguage } from '../../../shared/analysis-i18n';
import { monthBudgetFigures } from '../../../shared/budget-limit';
import { dayInMonth, daysBetween, daysRange, monthDays, monthOf, monthRange } from '../../../shared/calendar';
import { comparisonDays } from '../../../shared/insights';
import { categoryTotals, lifetimeBalance, monthTotals, rangeTotals, round2 } from '../../../shared/money';
import { today, walletSettings, type WalletSettings } from '../../../shared/wallet-settings';
import { dayLabel, resolveUserLanguage, runAnalyzer } from './analysis.activities';

/** Categories the note may talk about. */
const MAX_CATEGORIES = 8;

/** The requested month, or the current one for a scheduled run or an impossible request. */
function resolveMonth(
  year: number | undefined,
  month: number | undefined,
  wallet: WalletSettings,
): { year: number; month: number } {
  const current = monthOf(today(wallet));
  const isYear = Number.isInteger(year) && year! >= 1970 && year! <= 9999;
  const isMonth = Number.isInteger(month) && month! >= 1 && month! <= 12;
  return { year: isYear ? year! : current.year, month: isMonth ? month! : current.month };
}

/** Days left in the month after today: 0 for a past month, all of them for a future one. */
function daysRemaining(year: number, month: number, wallet: WalletSettings): number {
  const { last, count } = monthDays(year, month);
  return Math.min(count, Math.max(0, daysBetween(today(wallet), last)));
}

/**
 * Stable hash over the only things that should force a recompute. Language
 * and prompt version are part of it: a tenant who switches language (or an
 * admin who edits the prompt) must get a regenerated note, not a stale skip.
 */
function computeSourceHash(parts: {
  dailySummaries: string[];
  totals: { income: number; expenses: number; net: number };
  balance: number;
  budgetSnapshot: MonthlyAnalysisBudgetSnapshot | null;
  categories: MonthlyAnalysisContext['categories'];
  previousTotals: MonthlyAnalysisContext['previousTotals'];
  language: string;
  promptVersion: number;
}): string {
  const payload = JSON.stringify({
    s: parts.dailySummaries,
    t: parts.totals,
    b: parts.balance,
    g: parts.budgetSnapshot,
    c: parts.categories,
    p: parts.previousTotals,
    l: parts.language,
    v: parts.promptVersion,
  });
  return createHash('sha256').update(payload).digest('hex');
}

export function createMonthlyAnalysisActivities(container: DependencyContainer) {
  const analyzerRegistry = container.resolve<FinancialAnalyzerRegistry>('FinancialAnalyzerRegistry');
  const pipelineStepRepo = container.resolve<PipelineStepRepositoryInterface>(
    'PipelineStepRepositoryInterface'
  );

  return {
    /**
     * Step 1: Aggregate the month's context.
     *
     * Numbers are computed by DB aggregation (no AI). The daily summaries are
     * collected as compact narrative input. The existing row + sourceHash let
     * the workflow skip the AI call when nothing changed.
     */
    async aggregateMonthlyContext(input: {
      userId: string;
      year?: number;
      month?: number;
    }): Promise<MonthlyAnalysisContext> {
      Context.current().heartbeat('aggregate-start');

      const { userId } = input;
      const wallet = await walletSettings(userId);
      const { currency } = wallet;
      const { year, month } = resolveMonth(input.year, input.month, wallet);
      const language = await resolveUserLanguage(userId);

      const { income, expenses } = await monthTotals(wallet, year, month);
      const totals = { income, expenses, net: round2(income - expenses) };
      const balance = await lifetimeBalance(wallet);

      // Budget snapshot for the target month, as the budget screen shows it:
      // effective (possibly carried-forward) cap and live spending.
      const figures = await monthBudgetFigures(wallet, year, month);
      const budgetSnapshot: MonthlyAnalysisBudgetSnapshot | null = figures
        ? { ...figures, daysRemainingInPeriod: daysRemaining(year, month, wallet) }
        : null;

      // The same days of the month before, so that a running month compares fairly.
      const { first, last } = monthDays(year, month);
      const now = today(wallet);
      const before = comparisonDays(first, now >= first && now < last ? now : last);
      const previousDays = daysRange(before.first, before.last, wallet.timezone);
      const [previousTotals, current, previous] = await Promise.all([
        rangeTotals(wallet, previousDays),
        categoryTotals(wallet, monthRange(year, month, wallet.timezone)),
        categoryTotals(wallet, previousDays),
      ]);
      const categories = current.slice(0, MAX_CATEGORIES).map(({ category, total }) => ({
        category,
        total,
        previousTotal: previous.find((row) => row.category === category)?.total ?? 0,
      }));

      // The month's daily short summaries, oldest-first. The only narrative
      // input to the model. Bounded to MONTHLY_MAX_DAILY_SUMMARIES.
      const dailyDocs = await TransactionAnalysis.find({
        userId,
        analysisDate: { $gte: dayLabel(monthDays(year, month).first), $lte: dayLabel(monthDays(year, month).last) },
      })
        .sort({ analysisDate: 1 })
        .limit(MONTHLY_MAX_DAILY_SUMMARIES)
        .select({ summary: 1, analysisDate: 1 })
        .lean();
      const dailySummaries = dailyDocs
        .map((d) => d.summary)
        .filter(Boolean);

      // Prior month's note (single string) for month-over-month context.
      const prior = monthOf(dayInMonth(monthDays(year, month).first, -1, 1));
      const priorDoc = await MonthlyAnalysis.findOne({ userId, ...prior })
        .select({ note: 1, status: 1 })
        .lean();
      const priorMonthNote =
        (priorDoc?.status === 'ready' && priorDoc.note) || null;

      const step = await pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.ANALYZE_MONTH);

      const sourceHash = computeSourceHash({
        dailySummaries,
        totals,
        balance,
        budgetSnapshot,
        categories,
        previousTotals,
        language,
        promptVersion: step.version,
      });

      // Existing row for this month — lets the workflow skip an unchanged run.
      const existingDoc = await MonthlyAnalysis.findOne({ userId, year, month })
        .select({ 'inputs.sourceHash': 1, status: 1 })
        .lean();
      const existing = existingDoc
        ? {
            analysisId: String(existingDoc._id),
            sourceHash: existingDoc.inputs?.sourceHash ?? '',
            status: existingDoc.status,
          }
        : null;

      return {
        userId,
        year,
        month,
        currency,
        language,
        dailyCount: dailySummaries.length,
        dailySummaries,
        totals,
        balance,
        budgetSnapshot,
        categories,
        previousTotals,
        priorMonthNote,
        sourceHash,
        existing,
        promptVersion: step.version,
      };
    },

    /** Step 2: the note, from the monthly analyzer. */
    async analyzeMonthlyContext(context: MonthlyAnalysisContext): Promise<MonthlyAnalysisAIResult> {
      const analyzer = analyzerRegistry.get<MonthlyAnalysisContext, MonthlyAnalysisAIResult>('monthly');
      return runAnalyzer((options) => analyzer.analyze(context, options));
    },

    /**
     * Step 3: Upsert the note keyed by (userId, year, month).
     *
     * Idempotent on re-run: the unique compound index on (userId, year, month)
     * means the same month overwrites instead of duplicating, satisfying the
     * "manual rerun" and "failed status" requirements.
     */
    async persistMonthlyAnalysis(
      input: PersistMonthlyAnalysisInput
    ): Promise<PersistMonthlyAnalysisResult> {
      Context.current().heartbeat('persist-start');

      const doc: Record<string, unknown> = {
        userId: input.userId,
        year: input.year,
        month: input.month,
        currency: input.currency,
        language: resolveAnalysisLanguage(input.language),
        inputs: input.inputs,
        status: input.status,
        generatedAt: new Date(),
      };

      if (input.ai) {
        doc.note = input.ai.note;
        doc.modelMeta = input.ai.modelMeta;
        doc.failureReason = undefined;
      } else {
        doc.note = '';
        doc.modelMeta = { model: 'none', promptVersion: 0, tokensIn: 0, tokensOut: 0 };
        doc.failureReason = input.failureReason ?? 'unknown';
      }

      const result = await MonthlyAnalysis.findOneAndUpdate(
        { userId: input.userId, year: input.year, month: input.month },
        { $set: doc },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
      );

      return { analysisId: String(result._id) };
    },
  };
}

export type MonthlyAnalysisActivities = ReturnType<typeof createMonthlyAnalysisActivities>;
