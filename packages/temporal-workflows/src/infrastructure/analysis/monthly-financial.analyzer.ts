/** Writes the monthly note: every figure and the budget verdict from code, words from the model. */
import { z } from 'zod';

import { AIGatewayInterface } from '../../application/interfaces/gateways/ai-gateway.interface';
import { AnalyzerRunOptions, FinancialAnalyzerInterface } from '../../application/interfaces/analysis/financial-analyzer.interface';
import { PipelineStepRepositoryInterface } from '../../application/interfaces/repositories/pipeline-step-repository.interface';
import { generateReport } from '../../application/analysis/generate-report';
import { MonthlyAnalysisAIResult, MonthlyAnalysisContext } from '../../shared/types';
import { MONTHLY_NOTE_MAX_CHARS, PIPELINE_STEP_KEYS } from '../../shared/constants';
import { languageDirectiveName, resolveAnalysisLanguage } from '../../shared/analysis-i18n';
import { renderTemplate } from '../../shared/render-template';
import { monthlyFacts, monthlyNoteFromFigures } from './monthly-facts';
import { createMonthlyAnalysisTools } from './tools/monthly.tools';

const NoteSchema = z.object({ note: z.string().trim().min(1) });

function truncateNote(note: string): string {
  if (note.length <= MONTHLY_NOTE_MAX_CHARS) return note;
  const cut = note.slice(0, MONTHLY_NOTE_MAX_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd();
}

export class MonthlyFinancialAnalyzer
  implements FinancialAnalyzerInterface<MonthlyAnalysisContext, MonthlyAnalysisAIResult>
{
  readonly kind = 'monthly';

  constructor(
    private readonly aiGateway: AIGatewayInterface,
    private readonly pipelineStepRepo: PipelineStepRepositoryInterface
  ) {}

  async analyze(context: MonthlyAnalysisContext, options?: AnalyzerRunOptions): Promise<MonthlyAnalysisAIResult> {
    const language = resolveAnalysisLanguage(context.language);
    const step = await this.pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.ANALYZE_MONTH);
    const facts = monthlyFacts(context);
    const { budget } = facts;
    const vars = {
      language: languageDirectiveName(language),
      facts_json: JSON.stringify(facts),
      // Used by prompts seeded before `facts_json`, which an admin may have kept.
      year: String(context.year),
      month: String(context.month),
      currency: context.currency,
      daily_count: String(context.dailyCount),
      daily_summaries_json: JSON.stringify(context.dailySummaries),
      totals_income: String(context.totals.income),
      totals_expenses: String(context.totals.expenses),
      totals_net: String(context.totals.net),
      balance: String(context.balance),
      budget_snapshot_json: JSON.stringify(context.budgetSnapshot),
      days_remaining: String(context.budgetSnapshot?.daysRemainingInPeriod ?? ''),
      prior_month_note: context.priorMonthNote ?? '',
      has_budget: String(budget !== null),
      budget_total: String(budget?.total ?? ''),
      budget_spent: String(budget?.spent ?? ''),
      budget_remaining: String(budget ? budget.remaining - budget.exceededBy : ''),
      budget_percent_used: String(budget?.percentUsed ?? ''),
      over_budget: String(budget?.status === 'over_budget'),
      budget_status: budget?.status ?? 'no_budget',
      has_data: String(facts.hasData),
    };

    const { report, toolCalls, tokensIn, tokensOut } = await generateReport(this.aiGateway, {
      ...options,
      caller: { userId: context.userId, feature: 'analyze_month' },
      systemPrompt: renderTemplate(step.systemPrompt, vars),
      userPrompt: renderTemplate(step.userPromptTemplate, vars),
      temperature: step.temperature,
      maxTokens: step.maxTokens,
      tools: createMonthlyAnalysisTools(),
      scope: { userId: context.userId },
      facts: { ...facts, month: undefined },
      parse: (answer) => NoteSchema.safeParse(answer).data ?? null,
      textOf: ({ note }) => note,
    });

    return {
      note: truncateNote(report?.note ?? monthlyNoteFromFigures(facts, language)),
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
