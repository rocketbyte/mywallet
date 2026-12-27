import { Context } from '@temporalio/activity';
import { Email, WatchedSender } from '../../models';
import type { SenderEntry } from '../../shared/sender-match';
import {
  SaveEmailInput,
  SavedEmail,
  UpdateEmailProcessingInput,
  GetEmailsByIdsInput
} from '../../shared/types';

export const createEmailActivities = () => {
  return {
    /**
     * Save raw email to MongoDB (with duplicate check)
     */
    async saveEmail(input: SaveEmailInput): Promise<SavedEmail> {
      Context.current().heartbeat();

      // Check if email already exists for THIS tenant (per-tenant deduplication)
      const existing = await Email.findOne({
        userId: input.userId,
        emailId: input.emailId
      });
      if (existing) {
        console.log('Email already exists:', input.emailId);
        return {
          id: existing._id.toString(),
          emailId: existing.emailId,
          subject: existing.subject,
          from: existing.from,
          date: existing.date,
          isProcessed: existing.isProcessed
        };
      }

      // Create new email document with userId
      const email = new Email({
        userId: input.userId,
        emailId: input.emailId,
        threadId: input.threadId,
        from: input.from,
        to: input.to,
        subject: input.subject,
        date: input.date,
        body: input.body,
        snippet: input.snippet,
        rawHtml: input.rawHtml,
        isProcessed: false,
        fetchedBy: input.fetchedBy,
        fetchedAt: new Date()
      });

      await email.save();

      console.log(`Email saved: ${email._id.toString()}`);

      return {
        id: email._id.toString(),
        emailId: email.emailId,
        subject: email.subject,
        from: email.from,
        date: email.date,
        isProcessed: email.isProcessed
      };
    },

    /**
     * Update email after processing
     */
    async updateEmailProcessing(input: UpdateEmailProcessingInput): Promise<void> {
      Context.current().heartbeat();

      await Email.findOneAndUpdate(
        {
          userId: input.userId,
          emailId: input.emailId
        },
        {
          isProcessed: input.isProcessed,
          processedAt: input.processedAt,
          processingWorkflowId: input.processingWorkflowId,
          matchedPatternId: input.matchedPatternId,
          matchedPatternName: input.matchedPatternName,
          transactionId: input.transactionId,
          confidence: input.confidence,
          processingError: input.processingError
        }
      );

      console.log(`Email processing updated: ${input.emailId}`);
    },

    /**
     * The tenant's sender watchlist, normalized. Loaded once per processing
     * batch by the email-processing workflow so the sender gate is recorded in
     * workflow history (deterministic on replay).
     */
    async getWatchedSenders(userId: string): Promise<SenderEntry[]> {
      Context.current().heartbeat();

      const rows = await WatchedSender.find({ userId }).sort({ value: 1 }).lean();
      return rows.map(row => ({ value: row.value, kind: row.kind }));
    },

    /**
     * Get emails by IDs (for sync workflow processing)
     */
    async getEmailsByIds(input: GetEmailsByIdsInput): Promise<SavedEmail[]> {
      Context.current().heartbeat();

      const emails = await Email.find({
        userId: input.userId,
        emailId: { $in: input.emailIds }
      });

      return emails.map(email => ({
        id: email._id.toString(),
        emailId: email.emailId,
        threadId: email.threadId,
        subject: email.subject,
        from: email.from,
        to: email.to,
        date: email.date,
        body: email.body,
        snippet: email.snippet,
        isProcessed: email.isProcessed
      }));
    }
  };
};

export type EmailActivities = ReturnType<typeof createEmailActivities>;
