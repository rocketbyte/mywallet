/** Writes the daily report: figures and anomalies from code, words from the model. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { AIGatewayInterface } from '../../application/interfaces/gateways/ai-gateway.interface';
import { AnalyzerRunOptions, FinancialAnalyzerInterface } from '../../application/interfaces/analysis/financial-analyzer.interface';
import { PipelineStepRepositoryInterface } from '../../application/interfaces/repositories/pipeline-step-repository.interface';
import { generateReport } from '../../application/analysis/generate-report';
import { DailyAnalysisAIResult, DailyAnalysisContext } from '../../shared/types';
import { addDays } from '../../shared/calendar';
import { PIPELINE_STEP_KEYS } from '../../shared/constants';
import {
  emptyDayFullSummary,
  emptyDaySummary,
  languageDirectiveName,
  resolveAnalysisLanguage,
} from '../../shared/analysis-i18n';
import { renderTemplate } from '../../shared/render-template';
import { anomalySuggestions, dailyFacts, dailyTextFromFigures } from './daily-facts';
import { createDailyAnalysisTools } from './tools/daily.tools';

const MAX_SUGGESTIONS = 4;

const text = z.string().trim().catch('');
const SuggestionSchema = z.object({
  id: z.string().min(1).catch(() => randomUUID()),
  title: z.string().trim().min(1).transform((title) => title.slice(0, 96)),
  body: z.string().trim().min(1),
  urgency: z.enum(['info', 'warn', 'urgent']).catch('info'),
  category: z.string().min(1).optional().catch(undefined),
});
const ReportSchema = z
  .object({
    summary: text.transform((summary) => summary.slice(0, 200)),
    fullSummary: text,
    suggestions: z
      .array(z.unknown())
      .catch([])
      .transform((items) => items.flatMap((item) => SuggestionSchema.safeParse(item).data ?? [])),
  })
  .refine(({ summary, fullSummary }) => summary !== '' || fullSummary !== '');

type Report = z.infer<typeof ReportSchema>;

export class DailyFinancialAnalyzer
  implements FinancialAnalyzerInterface<DailyAnalysisContext, DailyAnalysisAIResult>
{
  readonly kind = 'daily';

  constructor(
    private readonly aiGateway: AIGatewayInterface,
    private readonly pipelineStepRepo: PipelineStepRepositoryInterface
  ) {}

  async analyze(context: DailyAnalysisContext, options?: AnalyzerRunOptions): Promise<DailyAnalysisAIResult> {
    const language = resolveAnalysisLanguage(context.language);

    // A day without transactions leaves the model nothing to say.
    if (context.transactions.length === 0) {
      return {
        summary: emptyDaySummary(language),
        fullSummary: emptyDayFullSummary(language, context.analysisDate),
        suggestions: [],
        modelMeta: { model: 'none', promptVersion: 0, tokensIn: 0, tokensOut: 0 },
      };
    }

    const step = await this.pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.ANALYZE_DAY);
    const facts = dailyFacts(context);
    const vars = {
      language: languageDirectiveName(language),
      facts_json: JSON.stringify(facts),
      // Used by prompts seeded before `facts_json`, which an admin may have kept.
      today: addDays(context.analysisDate, 1),
      analysis_date: context.analysisDate,
      currency: context.currency,
      transaction_count: String(context.transactions.length),
      transactions_json: JSON.stringify(facts.transactions),
      totals_income: String(context.totals.income),
      totals_expenses: String(context.totals.expenses),
      totals_net: String(context.totals.net),
      balance: String(context.balance),
      budget_snapshot_json: JSON.stringify(facts.budget),
      days_remaining: String(context.budgetSnapshot?.daysRemainingInPeriod ?? ''),
      prior_summaries_json: JSON.stringify(context.priorSummaries),
    };

    const { report, toolCalls, tokensIn, tokensOut } = await generateReport<Report>(this.aiGateway, {
      ...options,
      caller: { userId: context.userId, feature: 'analyze_day' },
      systemPrompt: renderTemplate(step.systemPrompt, vars),
      userPrompt: renderTemplate(step.userPromptTemplate, vars),
      temperature: step.temperature,
      maxTokens: step.maxTokens,
      tools: createDailyAnalysisTools(),
      scope: { userId: context.userId },
      facts: { ...facts, date: undefined },
      parse: (answer) => ReportSchema.safeParse(answer).data ?? null,
      textOf: ({ summary, fullSummary, suggestions }) =>
        [summary, fullSummary, ...suggestions.flatMap(({ title, body }) => [title, body])].join('\n'),
    });

    const found = anomalySuggestions(facts.anomalies, context.currency, language);
    const merchants = facts.anomalies.map(({ merchant }) => merchant.toLowerCase());
    // The model's version of what the code already says would only repeat it.
    const others = (report?.suggestions ?? []).filter(
      ({ title, body }) => !merchants.some((merchant) => `${title} ${body}`.toLowerCase().includes(merchant)),
    );

    return {
      ...(report ? { summary: report.summary, fullSummary: report.fullSummary } : dailyTextFromFigures(facts, language)),
      suggestions: [...found, ...others].slice(0, Math.max(MAX_SUGGESTIONS, found.length)),
      modelMeta: {
        model: this.aiGateway.getModelName(),
        promptVersion: step.version,
        tokensIn,
        tokensOut,
        ...(toolCalls.length > 0 && { toolCalls }),
      },
    };
  }
}
