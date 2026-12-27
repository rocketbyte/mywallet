import { TransactionAnalysis, type Stored } from '../../../temporal-workflows/src/models';
import type {
  AnalysisInputs,
  AnalysisModelMeta,
  AnalysisSuggestion,
  TransactionAnalysisInterface,
} from '../../../temporal-workflows/src/models/transaction-analysis.model';
import { addDays } from '../../../temporal-workflows/src/shared/calendar';
import { today, walletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import { getTemporalClient } from '../config/temporal-client';
import { TASK_QUEUES } from '../../../temporal-workflows/src/shared/constants';

export interface AnalysisListFilters {
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export interface AnalysisDTO {
  id: string;
  userId: string;
  analysisDate: string;
  currency: string;
  /** Language the report text was written in ('en' | 'es'). */
  language: string;
  inputs: AnalysisInputs;
  summary: string;
  fullSummary: string;
  suggestions: AnalysisSuggestion[];
  modelMeta: AnalysisModelMeta;
  status: 'ready' | 'failed';
  failureReason?: string;
  generatedAt: string;
}

function toDTO(doc: Stored<TransactionAnalysisInterface>): AnalysisDTO {
  return {
    id: String(doc._id),
    userId: doc.userId,
    analysisDate: new Date(doc.analysisDate).toISOString().slice(0, 10),
    currency: doc.currency,
    language: doc.language ?? 'en',
    inputs: doc.inputs,
    summary: doc.summary ?? '',
    fullSummary: doc.fullSummary ?? '',
    suggestions: doc.suggestions ?? [],
    modelMeta: doc.modelMeta,
    status: doc.status,
    failureReason: doc.failureReason,
    generatedAt: new Date(doc.generatedAt).toISOString(),
  };
}

export class AnalysisService {
  async list(userId: string, filters: AnalysisListFilters) {
    const { from, to } = filters;
    const analysisDate = {
      ...(from && { $gte: new Date(`${from}T00:00:00.000Z`) }),
      ...(to && { $lte: new Date(`${to}T23:59:59.999Z`) }),
    };
    const query = { userId, ...((from || to) && { analysisDate }) };

    const [docs, total] = await Promise.all([
      TransactionAnalysis.find(query)
        .sort({ analysisDate: -1 })
        .skip(filters.offset)
        .limit(filters.limit)
        .lean(),
      TransactionAnalysis.countDocuments(query),
    ]);

    return {
      analyses: docs.map(toDTO),
      pagination: { total, limit: filters.limit, offset: filters.offset },
    };
  }

  async getLatest(userId: string): Promise<AnalysisDTO | null> {
    const doc = await TransactionAnalysis.findOne({ userId }).sort({ analysisDate: -1 }).lean();
    return doc ? toDTO(doc) : null;
  }

  async getById(userId: string, id: string): Promise<AnalysisDTO | null> {
    const doc = await TransactionAnalysis.findOne({ _id: id, userId }).lean();
    return doc ? toDTO(doc) : null;
  }

  async runNow(userId: string, analysisDate?: string): Promise<{ workflowId: string; runId: string }> {
    // A day that ended for the tenant, whatever the server's clock says.
    const date = analysisDate ?? addDays(today(await walletSettings(userId)), -1);
    const client = await getTemporalClient();
    const workflowId = `daily-analysis-wf-${userId}-${date}-${Date.now()}`;
    const handle = await client.workflow.start('dailyTransactionAnalysisWorkflow', {
      taskQueue: TASK_QUEUES.PIPELINE,
      workflowId,
      args: [{ userId, analysisDate: date }],
    });
    return { workflowId: handle.workflowId, runId: handle.firstExecutionRunId };
  }
}
