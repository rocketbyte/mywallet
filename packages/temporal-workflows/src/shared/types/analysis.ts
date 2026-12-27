/** The daily and monthly analysis workflows. Runs in flight hold these shapes in their history. */
import type { Anomaly } from '../anomalies';

export interface DailyAnalysisWorkflowInput {
  userId: string;
  /**
   * YYYY-MM-DD in the tenant's timezone. Optional — when omitted the
   * activity uses the tenant's yesterday. Schedules MUST omit
   * this so each daily fire targets the correct calendar day; only the
   * manual-rerun API path sets it explicitly.
   */
  analysisDate?: string;
}

export interface DailyAnalysisWorkflowResult {
  status: 'ready' | 'failed';
  analysisId?: string;
  reason?: string;
}

/** One executed analysis tool call, recorded on modelMeta for observability. */
export interface AnalysisToolCallMeta {
  name: string;
  args: Record<string, unknown>;
  ms: number;
}

export interface DailyAnalysisContext {
  userId: string;
  analysisDate: string;
  currency: string;
  /** Tenant's preferred report language ('en' | 'es'), resolved at aggregate time. */
  language: string;
  transactions: Array<{
    id: string;
    merchant: string;
    amount: number;
    currency: string;
    transactionType: 'debit' | 'credit';
    category: string;
    transactionDate: string;
  }>;
  totals: { income: number; expenses: number; net: number };
  balance: number;
  budgetSnapshot: {
    totalBudget: number;
    totalSpent: number;
    percentUsed: number;
    daysRemainingInPeriod: number;
  } | null;
  priorSummaries: string[];
  /** What the code found before the model runs. Absent in runs that began before it existed. */
  anomalies?: Anomaly[];
  promptVersion: number;
}

export interface DailyAnalysisAIResult {
  summary: string;
  fullSummary: string;
  suggestions: Array<{
    id: string;
    title: string;
    body: string;
    urgency: 'info' | 'warn' | 'urgent';
    category?: string;
  }>;
  modelMeta: {
    model: string;
    promptVersion: number;
    tokensIn: number;
    tokensOut: number;
    toolCalls?: AnalysisToolCallMeta[];
    /** Hash of the inputs, so an unchanged day is not analyzed twice. */
    sourceHash?: string;
  };
}

export interface PersistDailyAnalysisInput {
  userId: string;
  analysisDate: string;
  currency: string;
  /** Language the report text was written in ('en' | 'es'). */
  language: string;
  inputs: {
    transactionCount: number;
    totals: { income: number; expenses: number; net: number };
    balance: number;
    budgetSnapshot: DailyAnalysisContext['budgetSnapshot'];
  };
  ai: DailyAnalysisAIResult | null;
  status: 'ready' | 'failed';
  failureReason?: string;
}

export interface PersistDailyAnalysisResult {
  analysisId: string;
}

export interface MonthlyNoteWorkflowInput {
  userId: string;
  /**
   * Calendar year/month (month is 1-based, 1–12) in the tenant's timezone.
   * Optional — when omitted the activity resolves the current month in UTC at
   * run time. Schedules MUST omit these so each daily fire targets the current
   * month; only the manual-run API path may set them explicitly.
   */
  year?: number;
  month?: number;
}

export interface MonthlyNoteWorkflowResult {
  /** `skipped` = inputs unchanged since the last ready run, no AI call made. */
  status: 'ready' | 'failed' | 'skipped';
  analysisId?: string;
  reason?: string;
}

export interface MonthlyAnalysisBudgetSnapshot {
  totalBudget: number;
  totalSpent: number;
  percentUsed: number;
  daysRemainingInPeriod: number;
}

export interface MonthlyAnalysisContext {
  userId: string;
  year: number;
  month: number;
  currency: string;
  /** Tenant's preferred report language ('en' | 'es'), resolved at aggregate time. */
  language: string;
  dailyCount: number;
  /** Daily short summaries for the month, oldest-first. The only narrative input. */
  dailySummaries: string[];
  totals: { income: number; expenses: number; net: number };
  balance: number;
  budgetSnapshot: MonthlyAnalysisBudgetSnapshot | null;
  /** Expenses by category, largest first, against the same days of the month before. */
  categories?: { category: string; total: number; previousTotal: number }[];
  previousTotals?: { income: number; expenses: number };
  /** Prior month's note (≤320 chars) for month-over-month context, or null. */
  priorMonthNote: string | null;
  /** Hash over dailySummaries + numeric block; drives skip-when-unchanged. */
  sourceHash: string;
  /** Existing row for (userId, year, month), if any — lets the workflow skip. */
  existing: { analysisId: string; sourceHash: string; status: 'ready' | 'failed' } | null;
  promptVersion: number;
}

export interface MonthlyAnalysisAIResult {
  note: string;
  modelMeta: {
    model: string;
    promptVersion: number;
    tokensIn: number;
    tokensOut: number;
    toolCalls?: AnalysisToolCallMeta[];
  };
}

export interface PersistMonthlyAnalysisInput {
  userId: string;
  year: number;
  month: number;
  currency: string;
  /** Language the note text was written in ('en' | 'es'). */
  language: string;
  inputs: {
    dailyCount: number;
    totals: { income: number; expenses: number; net: number };
    balance: number;
    budgetSnapshot: MonthlyAnalysisBudgetSnapshot | null;
    sourceHash: string;
  };
  ai: MonthlyAnalysisAIResult | null;
  status: 'ready' | 'failed';
  failureReason?: string;
}

export interface PersistMonthlyAnalysisResult {
  analysisId: string;
}
