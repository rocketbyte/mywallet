/**
 * The pipeline from an email to a transaction.
 *
 * Step 1 — classifyEmail:   AI determines if the email is a bank transaction.
 * Step 2 — extractTransaction: AI extracts structured transaction data.
 * Step 3 — storeTransaction: Persists the result to MongoDB.
 *
 * Every step loads its prompt config from the `pipeline_steps` collection at
 * runtime, so prompts can be updated without redeploying the worker.
 */
import { ApplicationFailure, Context } from '@temporalio/activity';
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
import type { AiFeature } from '../../../shared/ai-usage';
import { emailForModel, hasOrderToModel, trimAroundAmounts } from '../../../shared/email-text';
import {
  ClassificationSchema,
  EMAIL_LIMITS,
  ExtractionSchema,
  MIN_CONFIDENCE,
  isAmountInEmail,
  isCardInEmail,
  isInjectedAmount,
  mayBeTransaction,
  readableEmail,
  transactionCurrency,
  type EmailText,
} from '../../../shared/extraction';
import { renderTemplate } from '../../../shared/render-template';
import { normalizeMerchant } from '../../../shared/normalize-merchant';
import { findInheritedFixedExpense } from '../../../shared/fixed-expense';
import { findCardLink } from '../../../shared/card-link';
import { evaluateBudgetAlert } from '../../../shared/budget-alert';
import { parseInstant } from '../../../shared/calendar';
import { walletSettings } from '../../../shared/wallet-settings';

const NOT_A_TRANSACTION = 'skipped: not a transaction';

export function createPipelineActivities(container: DependencyContainer) {
  const aiGateway = container.resolve<AIGatewayInterface>('AIGatewayInterface');
  const pipelineStepRepo = container.resolve<PipelineStepRepositoryInterface>('PipelineStepRepositoryInterface');
  const transactionRepo = container.resolve<TransactionRepositoryInterface>('TransactionRepositoryInterface');
  const emailRepo = container.resolve<EmailRepositoryInterface>('EmailRepositoryInterface');

  /** Asks the model, with a heartbeat so Temporal soon notices a dead worker. */
  async function ask(
    stepKey: string,
    feature: AiFeature,
    { userId, from, date }: { userId: string; from: string; date: Date },
    email: EmailText,
    vars: Record<string, string> = {},
  ): Promise<unknown> {
    const step = await pipelineStepRepo.getActiveStep(stepKey);
    const activity = Context.current();
    const heartbeat = setInterval(() => activity.heartbeat('ai-call-in-progress'), 20_000);
    try {
      const { data } = await aiGateway.extractStructuredData({
        caller: { userId, feature },
        systemPrompt: step.systemPrompt,
        userPrompt: renderTemplate(step.userPromptTemplate, {
          ...vars,
          email_subject: email.subject,
          email_from: emailForModel(from.replace(/[<>]/g, ' ')),
          email_body: email.body,
          email_date: new Date(date).toISOString(),
        }),
        temperature: step.temperature,
        maxTokens: step.maxTokens,
      });
      return data;
    } finally {
      clearInterval(heartbeat);
    }
  }

  return {
    /**
     * Step 1: whether the email reports a bank transaction. One without any amount does
     * not, and needs no model. An email that is not a transaction is finished here.
     */
    async classifyEmail(input: ClassifyEmailInput): Promise<ClassificationResult> {
      Context.current().heartbeat('started');
      const email = readableEmail(input);

      let result: ClassificationResult = {
        isTransaction: false,
        confidence: 1,
        reasoning: 'The email has no amount',
      };
      if (mayBeTransaction(email)) {
        const body = trimAroundAmounts(email.body, EMAIL_LIMITS.classify);
        const answer = await ask(PIPELINE_STEP_KEYS.CLASSIFY_EMAIL, 'classify_email', input, { ...email, body });
        // An answer in another shape fails the attempt, and Temporal asks again.
        result = ClassificationSchema.parse(answer);
      }
      if (!result.isTransaction) {
        await emailRepo.updateProcessingStatus(input.userId, input.emailId, {
          isProcessed: true,
          processedAt: new Date(),
          confidence: result.confidence,
          processingError: NOT_A_TRANSACTION,
        });
      }
      return result;
    },

    /**
     * Step 2: the transaction the email reports, checked against the email. What does
     * not match is marked for review; without a usable amount there is nothing to store.
     */
    async extractTransactionData(input: ExtractTransactionDataInput): Promise<RawTransactionData> {
      Context.current().heartbeat('started');
      const email = readableEmail(input);
      const sent = { ...email, body: trimAroundAmounts(email.body, EMAIL_LIMITS.extract) };

      const extract = async () => {
        const answer = await ask(PIPELINE_STEP_KEYS.EXTRACT_TRANSACTION, 'extract_transaction', input, sent, {
          transaction_type: input.classificationResult.transactionType ?? '',
        });
        const { success, data } = ExtractionSchema.safeParse(answer);
        return success && !isInjectedAmount(data.amount, input, email) ? data : null;
      };
      const data = (await extract()) ?? (await extract());
      if (!data) {
        throw ApplicationFailure.nonRetryable('The model gave no usable amount for the email', 'InvalidExtraction');
      }

      const wallet = await walletSettings(input.userId);
      const isCardShown = !data.accountLast4 || isCardInEmail(data.accountLast4, email);
      const isDoubtful =
        !isAmountInEmail(data.amount, email) ||
        !isCardShown ||
        hasOrderToModel(`${input.subject}\n${input.body}`) ||
        Math.min(data.confidence, input.classificationResult.confidence) < MIN_CONFIDENCE;

      return {
        ...data,
        merchant: normalizeMerchant(data.merchant) || 'Unknown',
        currency: transactionCurrency(data.currency, data.amount, email, wallet.currency),
        transactionDate: pickReliableDate(data.transactionDate, new Date(input.date), wallet.timezone),
        transactionType:
          data.transactionType ?? (input.classificationResult.transactionType === 'credit' ? 'credit' : 'debit'),
        bankName: data.bankName ?? '',
        // Digits the email does not show would link the purchase to the wrong card.
        accountLast4: isCardShown ? data.accountLast4 : undefined,
        ...(isDoubtful && { needsReview: true }),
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
        // An attempt that stopped after saving the transaction left the email open.
        await emailRepo.updateProcessingStatus(input.userId, input.emailId, {
          isProcessed: true,
          processedAt: new Date(),
          workflowId: input.workflowId,
          transactionId: existingByEmail.id,
          confidence: input.rawData.confidence,
        });
        // Re-evaluate on the idempotent path so a retry after the transaction
        // was written but before the alert was created still generates it.
        await evaluateBudgetAlert({
          userId: input.userId,
          category: input.rawData.category ?? 'other',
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
        await emailRepo.updateProcessingStatus(input.userId, input.emailId, {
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
      const { timezone } = await walletSettings(input.userId);
      const isFixedExpense =
        input.rawData.transactionType === 'debit' &&
        (await findInheritedFixedExpense({
          userId: input.userId,
          category: input.rawData.category ?? 'other',
          amount: input.rawData.amount,
          merchant: input.rawData.merchant,
          transactionDate: input.rawData.transactionDate,
          timezone,
        }));

      const cardLink = await findCardLink(
        input.userId,
        input.rawData.accountLast4,
        input.rawData.category ?? 'other',
      );

      const transaction = await transactionRepo.save({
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
        category: input.rawData.category ?? 'other',
        confidence: input.rawData.confidence,
        isFixedExpense,
        ...(input.rawData.needsReview && { needsReview: true }),
        ...cardLink,
        workflowId: input.workflowId,
        workflowRunId: input.workflowRunId,
        extractedData: { ...input.rawData }
      });

      await emailRepo.updateProcessingStatus(input.userId, input.emailId, {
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
        category: input.rawData.category ?? 'other',
        transactionType: input.rawData.transactionType,
        transactionDate: input.rawData.transactionDate,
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
function pickReliableDate(aiValue: unknown, receivedAt: Date, timezone: string): Date {
  const parsed = typeof aiValue === 'string' ? parseInstant(aiValue, timezone) : null;
  if (!parsed) return receivedAt;
  if (Math.abs(parsed.getTime() - receivedAt.getTime()) > MAX_AI_DATE_DRIFT_MS) return receivedAt;
  return parsed;
}
