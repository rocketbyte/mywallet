import { Email } from '../../../temporal-workflows/src/models';
import type { EmailInterface } from '../../../temporal-workflows/src/models/email.model';
import type { EmailFilters } from '../types/email.types';
import { escapeRegex } from '../../../temporal-workflows/src/shared/escape-regex';

const summary = (email: EmailInterface) => ({
  id: String(email._id),
  emailId: email.emailId,
  threadId: email.threadId,
  from: email.from,
  to: email.to,
  subject: email.subject,
  date: email.date,
  snippet: email.snippet,
  isProcessed: email.isProcessed,
  processedAt: email.processedAt,
  transactionId: email.transactionId,
  confidence: email.confidence,
  fetchedAt: email.fetchedAt,
});

const detail = (email: EmailInterface) => ({
  ...summary(email),
  body: email.body,
  rawHtml: email.rawHtml,
  processingWorkflowId: email.processingWorkflowId,
  matchedPatternId: email.matchedPatternId,
  matchedPatternName: email.matchedPatternName,
  processingError: email.processingError,
  fetchedBy: email.fetchedBy,
  createdAt: email.createdAt,
  updatedAt: email.updatedAt,
});

/** Reads a tenant's stored emails. */
export class EmailService {
  async list(userId: string, filters: EmailFilters) {
    const { limit, offset, isProcessed, fromAddress, startDate, endDate, searchTerm } = filters;
    const query: Record<string, unknown> = { userId };
    if (isProcessed !== undefined) query.isProcessed = isProcessed;
    if (fromAddress) query.from = { $regex: escapeRegex(fromAddress), $options: 'i' };
    if (searchTerm) query.$text = { $search: searchTerm };
    if (startDate || endDate) {
      query.date = { ...(startDate && { $gte: startDate }), ...(endDate && { $lte: endDate }) };
    }

    const [emails, total] = await Promise.all([
      Email.find(query)
        .select('-body -rawHtml')
        .sort({ date: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean<EmailInterface[]>(),
      Email.countDocuments(query),
    ]);
    return {
      emails: emails.map(summary),
      pagination: { total, limit, offset, hasMore: offset + limit < total },
    };
  }

  /** `emailId` is the provider's message id. */
  async getById(userId: string, emailId: string) {
    const email = await Email.findOne({ userId, emailId }).lean<EmailInterface>();
    return email && detail(email);
  }
}
