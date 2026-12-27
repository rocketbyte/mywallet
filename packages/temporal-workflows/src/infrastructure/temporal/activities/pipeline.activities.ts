/**
 * Pipeline Activities (Layer 3 - Interface Adapters)
 * Implements the 3-step AI transaction extraction pipeline.
 *
 * Step 1 — classifyEmail:   AI determines if the email is a bank transaction.
 * Step 2 — extractTransaction: AI extracts structured transaction data.
 * Step 3 — storeTransaction: Persists the result to MongoDB.
 *
 * Every step loads its prompt config from the `pipeline_steps` collection at
 * runtime, so prompts can be updated without redeploying the worker.
 */
import { Context } from '@temporalio/activity';
import { DependencyContainer } from 'tsyringe';

import { AIGatewayInterface } from '../../../application/interfaces/gateways/ai-gateway.interface';
import { PipelineStepRepositoryInterface } from '../../../application/interfaces/repositories/pipeline-step-repository.interface';
import { TransactionRepositoryInterface } from '../../../application/interfaces/repositories/transaction-repository.interface';
import { EmailRepositoryInterface } from '../../../application/interfaces/repositories/email-repository.interface';
import {
  ClassifyEmailInput,
  ClassificationResult,
  ExtractTransactionDataInput,
  RawTransactionData,
  StoreTransactionInput,
  StoredTransactionResult
} from '../../../shared/types';
import { PIPELINE_STEP_KEYS, DUPLICATE_LOOKBACK_MINUTES } from '../../../shared/constants';
import { normalizeMerchant } from '../../../shared/normalize-merchant';
import { findInheritedFixedExpense } from '../../../shared/fixed-expense';
import { findCardLink } from '../../../shared/card-link';
import { evaluateBudgetAlert } from '../../../shared/budget-alert';

// ---------------------------------------------------------------------------
// Template interpolation helper
// Replaces {{variable}} tokens in a prompt template with actual values.
// ---------------------------------------------------------------------------
function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
}

export function createPipelineActivities(container: DependencyContainer) {
  const aiGateway = container.resolve<AIGatewayInterface>('AIGatewayInterface');
  const pipelineStepRepo = container.resolve<PipelineStepRepositoryInterface>('PipelineStepRepositoryInterface');
  const transactionRepo = container.resolve<TransactionRepositoryInterface>('TransactionRepositoryInterface');
  const emailRepo = container.resolve<EmailRepositoryInterface>('EmailRepositoryInterface');

  return {
    /**
     * Step 1: Classify Email
     *
     * Asks the AI whether the email contains a bank transaction notification
     * (credit, debit, transfer, payment, refund, etc.).
     * Returns a classification result with confidence score.
     */
    async classifyEmail(input: ClassifyEmailInput): Promise<ClassificationResult> {
      Context.current().heartbeat('started');

      const step = await pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.CLASSIFY_EMAIL);

      const userMessage = renderTemplate(step.userPromptTemplate, {
        email_subject: input.subject,
        email_from: input.from,
        email_body: input.body,
        email_date: new Date(input.date).toISOString()
      });

      // Heartbeat every 20s during the AI call so Temporal detects a crashed
      // worker within heartbeatTimeout (2 min) rather than startToCloseTimeout.
      const heartbeat = setInterval(() => {
        try { Context.current().heartbeat('ai-call-in-progress'); } catch {}
      }, 20_000);

      let result;
      try {
        result = await aiGateway.extractStructuredData({
          systemPrompt: step.systemPrompt,
          userPrompt: userMessage,
          temperature: step.temperature,
          maxTokens: step.maxTokens,
          responseFormat: 'json'
        });
      } finally {
        clearInterval(heartbeat);
      }

      const data = result.data as Partial<ClassificationResult>;

      return {
        isTransaction: data.isTransaction ?? false,
        confidence: data.confidence ?? result.confidence ?? 0,
        transactionType: data.transactionType,
        reasoning: data.reasoning
      };
    },

    /**
     * Step 2: Extract Transaction Data
     *
     * Asks the AI to extract all relevant financial details from the email
     * and return them as structured JSON.
     */
    async extractTransactionData(input: ExtractTransactionDataInput): Promise<RawTransactionData> {
      Context.current().heartbeat('started');

      const step = await pipelineStepRepo.getActiveStep(PIPELINE_STEP_KEYS.EXTRACT_TRANSACTION);

      const userMessage = renderTemplate(step.userPromptTemplate, {
        email_subject: input.subject,
        email_from: input.from,
        email_body: input.body,
        email_date: new Date(input.date).toISOString(),
        transaction_type: input.classificationResult.transactionType ?? ''
      });

      const heartbeat = setInterval(() => {
        try { Context.current().heartbeat('ai-call-in-progress'); } catch {}
      }, 20_000);

      let result;
      try {
        result = await aiGateway.extractStructuredData({
          systemPrompt: step.systemPrompt,
          userPrompt: userMessage,
          temperature: step.temperature,
          maxTokens: step.maxTokens,
          responseFormat: 'json'
        });
      } finally {
        clearInterval(heartbeat);
      }

      const data = result.data as Partial<RawTransactionData>;

      // Prefer the bank's transaction date from the body, but fall back to
      // the email's receivedAt when the AI returns nothing OR a date that's
      // suspiciously far from when the bank actually notified us. This
      // catches the small-model hallucination case (e.g. a 4B model
      // inventing "tomorrow at noon UTC" for an email with no date in the
      // body). 30 days is generous — a real bank notification is almost
      // never delayed that long.
      const emailDate = new Date(input.date);
      const transactionDate = pickReliableDate(data.transactionDate, emailDate);

      const normalizedMerchant = normalizeMerchant(data.merchant) || 'Unknown';

      return {
        merchant: normalizedMerchant,
        amount: Number(data.amount) || 0,
        currency: data.currency ?? 'USD',
        transactionDate,
        transactionType: data.transactionType ?? (input.classificationResult.transactionType === 'credit' ? 'credit' : 'debit'),
        bankName: data.bankName ?? '',
        accountLast4: data.accountLast4,
        referenceNumber: data.referenceNumber,
        category: data.category ?? 'Other',
        description: data.description,
        confidence: data.confidence ?? result.confidence ?? 0
      };
    },

    /**
     * Step 3: Store Transaction
     *
     * Persists the extracted transaction data via the injected repositories.
     * Marks the source email as processed.
     *
     * Skips persistence when:
     *   1. The same email was already processed for this tenant (idempotency).
     *   2. A recent transaction with the same amount, currency and direction
     *      already exists within DUPLICATE_LOOKBACK_MINUTES (deduplication of
     *      the same purchase re-notified).
     */
    async storeTransaction(input: StoreTransactionInput): Promise<StoredTransactionResult> {
      Context.current().heartbeat();

      // 1. Idempotency check — same email re-processed.
      const existingByEmail = await transactionRepo.findByEmailId(input.userId, input.emailId);
      if (existingByEmail) {
        // Re-evaluate on the idempotent path so a retry after the transaction
        // was written but before the alert was created still generates it.
        await evaluateBudgetAlert({
          userId: input.userId,
          category: input.rawData.category ?? 'Other',
          transactionType: input.rawData.transactionType,
          transactionDate: input.rawData.transactionDate,
          currency: input.rawData.currency,
        });
        return {
          transactionId: existingByEmail.id,
          merchant: existingByEmail.merchant,
          amount: existingByEmail.amount,
          currency: existingByEmail.currency,
          isDuplicate: true,
          duplicateReason: 'same-email'
        };
      }

      // 2. Recent duplicate check — same amount/currency/type within the lookback window.
      const recentDuplicate = await transactionRepo.findRecentDuplicate({
        userId: input.userId,
        amount: input.rawData.amount,
        currency: input.rawData.currency,
        transactionType: input.rawData.transactionType,
        near: input.rawData.transactionDate,
        windowMinutes: DUPLICATE_LOOKBACK_MINUTES
      });
      if (recentDuplicate) {
        await emailRepo.updateProcessingStatus(input.emailId, {
          isProcessed: true,
          processedAt: new Date(),
          workflowId: input.workflowId,
          transactionId: recentDuplicate.id,
          confidence: input.rawData.confidence,
          matchedPatternId: input.patternId,
          matchedPatternName: input.patternName
        });
        return {
          transactionId: recentDuplicate.id,
          merchant: recentDuplicate.merchant,
          amount: recentDuplicate.amount,
          currency: recentDuplicate.currency,
          isDuplicate: true,
          duplicateReason: 'recent-same-amount'
        };
      }

      // Fetch source email to denormalize fields onto the transaction record
      const sourceEmail = await emailRepo.findById(input.userId, input.emailId);

      // Inherit the fixed-expense flag from a matching transaction in the previous
      // month, so recurring email charges stay flagged consistently with manual
      // entries. Runs only for genuine inserts (after the dedup checks above) and
      // only for expenses — income (credit) is never a fixed expense.
      const isFixedExpense =
        input.rawData.transactionType === 'debit' &&
        (await findInheritedFixedExpense({
          userId: input.userId,
          category: input.rawData.category ?? 'Other',
          amount: input.rawData.amount,
          merchant: input.rawData.merchant,
          transactionDate: input.rawData.transactionDate,
        }));

      const cardLink = await findCardLink(
        input.userId,
        input.rawData.accountLast4,
        input.rawData.category ?? 'Other',
      );

      const transaction = await transactionRepo.save({
        id: '',
        emailId: input.emailId,
        userId: input.userId,
        emailSubject: sourceEmail?.subject ?? '',
        emailDate: sourceEmail?.date ?? new Date(),
        emailFrom: sourceEmail?.from ?? '',
        rawEmailText: sourceEmail?.body ?? '',
        transactionDate: input.rawData.transactionDate,
        merchant: input.rawData.merchant,
        amount: input.rawData.amount,
        currency: input.rawData.currency,
        transactionType: input.rawData.transactionType,
        bankName: input.rawData.bankName,
        accountNumber: input.rawData.accountLast4 ?? '',
        category: input.rawData.category ?? 'Other',
        confidence: input.rawData.confidence,
        isFixedExpense,
        ...cardLink,
        workflowId: input.workflowId,
        workflowRunId: input.workflowRunId,
        rawData: input.rawData
      } as any);

      await emailRepo.updateProcessingStatus(input.emailId, {
        isProcessed: true,
        processedAt: new Date(),
        workflowId: input.workflowId,
        transactionId: transaction.id,
        confidence: input.rawData.confidence,
        matchedPatternId: input.patternId,
        matchedPatternName: input.patternName
      });

      // After a genuine insert, raise an over-budget alert if this debit pushed
      // its category's month-to-date spend to or past its budget limit.
      await evaluateBudgetAlert({
        userId: input.userId,
        category: transaction.category ?? 'Other',
        transactionType: transaction.transactionType,
        transactionDate: transaction.transactionDate,
        currency: transaction.currency,
      });

      return {
        transactionId: transaction.id,
        merchant: transaction.merchant,
        amount: transaction.amount,
        currency: transaction.currency
      };
    }
  };
}

export type PipelineActivities = ReturnType<typeof createPipelineActivities>;

const MAX_AI_DATE_DRIFT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Returns the AI-extracted date when it parses cleanly and is within
 * MAX_AI_DATE_DRIFT_MS of the email's receivedAt; otherwise returns
 * receivedAt. Guards against small models hallucinating a future date
 * for emails that contain no date in the body.
 */
function pickReliableDate(aiValue: unknown, receivedAt: Date): Date {
  if (typeof aiValue !== 'string' || !aiValue) return receivedAt;
  const parsed = new Date(aiValue);
  if (Number.isNaN(parsed.getTime())) return receivedAt;
  if (Math.abs(parsed.getTime() - receivedAt.getTime()) > MAX_AI_DATE_DRIFT_MS) return receivedAt;
  return parsed;
}
