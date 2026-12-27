/**
 * Daily Transaction Analysis Activities (Layer 3 — Interface Adapters)
 *
 * Three activities driving `dailyTransactionAnalysisWorkflow`:
 *
 *   aggregateDailyContext  — read-only DB pull of yesterday's transactions,
 *                            balance, current-month budget snapshot, recent
 *                            prior short summaries, and the tenant's language.
 *   analyzeDailyContext    — delegates to the 'daily' analyzer strategy
 *                            producing { summary, fullSummary, suggestions }.
 *   persistDailyAnalysis   — upsert one TransactionAnalysis row keyed by
 *                            (userId, analysisDate).
 *
 * Prior summaries (not full reports) are fed to the AI as compact trend
 * context, intentionally bounded by ANALYSIS_PRIOR_SUMMARIES so prompt
 * tokens stay small.
 */
import { createHash } from 'node:crypto';
import { ApplicationFailure, Context } from '@temporalio/activity';
import { DependencyContainer } from 'tsyringe';

import { Transaction } from '../../../models/transaction.model';
import { TransactionAnalysis } from '../../../models/transaction-analysis.model';
import { User } from '../../../models/user.model';
import { ModelUnavailableError } from '../../../application/analysis/generate-report';
import {
  AnalyzerRunOptions,
  FinancialAnalyzerRegistry,
} from '../../../application/interfaces/analysis/financial-analyzer.interface';
import { PipelineStepRepositoryInterface } from '../../../application/interfaces/repositories/pipeline-step-repository.interface';
import {
  DailyAnalysisAIResult,
  DailyAnalysisContext,
  PersistDailyAnalysisInput,
  PersistDailyAnalysisResult,
} from '../../../shared/types';
import { PIPELINE_STEP_KEYS, ANALYSIS_PRIOR_SUMMARIES } from '../../../shared/constants';
import { findAnomalies } from '../../../shared/anomalies';
import { resolveAnalysisLanguage } from '../../../shared/analysis-i18n';
import { monthBudgetFigures } from '../../../shared/budget-limit';
import { addDays, daysBetween, daysRange, monthDays, monthOf, startOfDay, type Day } from '../../../shared/calendar';
import { countable, lifetimeBalance, round2 } from '../../../shared/money';
import { today, walletSettings, type WalletSettings } from '../../../shared/wallet-settings';

/** Earlier charges of a merchant that say what it usually charges. */
const MERCHANT_HISTORY = 50;

/**
 * Tenant's preferred report language. userId is the User _id; an invalid id
 * or a missing/unset user degrades to English rather than failing the run.
 */
export async function resolveUserLanguage(userId: string): Promise<'en' | 'es'> {
  try {
    const user = await User.findById(userId).select({ language: 1 }).lean();
    return resolveAnalysisLanguage(user?.language);
  } catch {
    return 'en';
  }
}

/** The requested day, or yesterday for a scheduled run and for anything that is not a day. */
function resolveAnalysisDay(input: string | undefined, wallet: WalletSettings): Day {
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(input ?? '') && !Number.isNaN(Date.parse(input!));
  return isDay ? input! : addDays(today(wallet), -1);
}

/** Reports are stored under their day at midnight UTC: a label, not an instant. */
export function dayLabel(day: Day): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/**
 * Runs an analyzer with a heartbeat, so Temporal soon notices a dead worker. When the
 * model failed twice, asking Temporal for another attempt would break the limit of two
 * calls: the run is recorded as failed instead.
 */
export async function runAnalyzer<T>(analyze: (options: AnalyzerRunOptions) => Promise<T>): Promise<T> {
  const activity = Context.current();
  activity.heartbeat('analyze-start');
  const heartbeat = setInterval(() => activity.heartbeat('ai-call-in-progress'), 20_000);
  try {
    return await analyze({ heartbeat: () => activity.heartbeat('analyzing') });
  } catch (error) {
    if (error instanceof ModelUnavailableError) throw ApplicationFailure.nonRetryable(error.message, error.name);
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}

/** What each merchant of the day charged before it, latest first. */
async function merchantHistory(
  wallet: WalletSettings,
  charges: { merchant: string }[],
  day: Day,
): Promise<Map<string, number[]>> {
  const merchants = [...new Set(charges.map(({ merchant }) => merchant))];
  const amounts = await Promise.all(
    merchants.map((merchant) =>
      Transaction.find({
        ...countable(wallet),
        merchant,
        transactionType: 'debit',
        transactionDate: { $lt: startOfDay(day, wallet.timezone) },
      })
        .sort({ transactionDate: -1 })
        .limit(MERCHANT_HISTORY)
        .select('amount')
        .lean(),
    ),
  );
  return new Map(merchants.map((merchant, i) => [merchant, amounts[i].map(({ amount }) => amount)]));
}

export function createAnalysisActivities(container: DependencyContainer) {
  const analyzerRegistry = container.resolve<FinancialAnalyzerRegistry>('FinancialAnalyzerRegistry');
  const pipelineStepRepo = container.resolve<PipelineStepRepositoryInterface>(
    'PipelineStepRepositoryInterface'
  );

  return {
    /**
     * Step 1: Aggregate the day's context.
     *
     * Pulls yesterday's transactions, current balance, current-month budget
     * snapshot, and the last N short summaries from prior analyses. Returns
     * a typed context that the AI step will render into its prompt.
     */
    async aggregateDailyContext(input: {
      userId: string;
      analysisDate?: string;
    }): Promise<DailyAnalysisContext> {
      Context.current().heartbeat('aggregate-start');

      const { userId } = input;
      const wallet = await walletSettings(userId);
      const { currency } = wallet;
      const analysisDate = resolveAnalysisDay(input.analysisDate, wallet);
      const language = await resolveUserLanguage(userId);

      const transactionsDocs = await Transaction.find({
        ...countable(wallet),
        transactionDate: daysRange(analysisDate, analysisDate, wallet.timezone),
      })
        .sort({ transactionDate: 1 })
        .lean();

      let income = 0;
      let expenses = 0;
      const transactions = transactionsDocs.map((t) => {
        const amount = Math.abs(t.amount);
        if (t.transactionType === 'credit') income += amount;
        else expenses += amount;
        return {
          id: String(t._id),
          merchant: t.merchant,
          amount,
          currency: t.currency,
          transactionType: t.transactionType,
          category: t.category,
          transactionDate: t.transactionDate.toISOString(),
        };
      });
      const totals = { income: round2(income), expenses: round2(expenses), net: round2(income - expenses) };

      // Up to the end of the analyzed day, so a later run describes the same day.
      const balance = await lifetimeBalance(wallet, analysisDate);
      const anomalies = findAnomalies(transactions, await merchantHistory(wallet, transactions, analysisDate));

      // Current-month budget snapshot, as the budget screen shows it.
      const { year, month } = monthOf(analysisDate);
      const figures = await monthBudgetFigures(wallet, year, month);
      const budgetSnapshot = figures
        ? { ...figures, daysRemainingInPeriod: daysBetween(analysisDate, monthDays(year, month).last) }
        : null;

      // The summaries of the days before this one, oldest-first.
      const priorDocs = await TransactionAnalysis.find({ userId, analysisDate: { $lt: dayLabel(analysisDate) } })
        .sort({ analysisDate: -1 })
        .limit(ANALYSIS_PRIOR_SUMMARIES)
        .select({ summary: 1, analysisDate: 1 })
        .lean();
      const priorSummaries = priorDocs
        .map((d) => d.summary)
        .filter(Boolean)
        .reverse();

      const step = await pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.ANALYZE_DAY);

      return {
        userId,
        analysisDate,
        currency,
        language,
        transactions,
        totals,
        balance,
        budgetSnapshot,
        priorSummaries,
        anomalies,
        promptVersion: step.version,
      };
    },

    /**
     * Step 2: the report, from the daily analyzer. A day whose inputs did not change
     * since its last ready report keeps that report, without a model call.
     */
    async analyzeDailyContext(context: DailyAnalysisContext): Promise<DailyAnalysisAIResult> {
      const sourceHash = createHash('sha256').update(JSON.stringify(context)).digest('hex');
      const same = await TransactionAnalysis.findOne({
        userId: context.userId,
        analysisDate: dayLabel(context.analysisDate),
        status: 'ready',
        'modelMeta.sourceHash': sourceHash,
      }).lean();
      if (same) {
        const { summary, fullSummary, suggestions, modelMeta } = same;
        return { summary, fullSummary, suggestions, modelMeta };
      }

      const analyzer = analyzerRegistry.get<DailyAnalysisContext, DailyAnalysisAIResult>('daily');
      const report = await runAnalyzer((options) => analyzer.analyze(context, options));
      return { ...report, modelMeta: { ...report.modelMeta, sourceHash } };
    },

    /**
     * Step 3: Upsert the report keyed by (userId, analysisDate).
     *
     * Idempotent on re-run: the unique compound index on (userId, analysisDate)
     * means the same day overwrites instead of duplicating, satisfying the
     * "manual rerun" and "failed status" requirements.
     */
    async persistDailyAnalysis(
      input: PersistDailyAnalysisInput
    ): Promise<PersistDailyAnalysisResult> {
      Context.current().heartbeat('persist-start');

      const analysisDate = dayLabel(input.analysisDate);

      const doc: Record<string, unknown> = {
        userId: input.userId,
        analysisDate,
        currency: input.currency,
        language: resolveAnalysisLanguage(input.language),
        inputs: input.inputs,
        status: input.status,
        generatedAt: new Date(),
      };

      if (input.ai) {
        doc.summary = input.ai.summary;
        doc.fullSummary = input.ai.fullSummary;
        doc.suggestions = input.ai.suggestions;
        doc.modelMeta = input.ai.modelMeta;
        doc.failureReason = undefined;
      } else {
        doc.summary = '';
        doc.fullSummary = '';
        doc.suggestions = [];
        doc.modelMeta = { model: 'none', promptVersion: 0, tokensIn: 0, tokensOut: 0 };
        doc.failureReason = input.failureReason ?? 'unknown';
      }

      const result = await TransactionAnalysis.findOneAndUpdate(
        { userId: input.userId, analysisDate },
        { $set: doc },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
      );

      return { analysisId: String(result._id) };
    },
  };
}

export type AnalysisActivities = ReturnType<typeof createAnalysisActivities>;
