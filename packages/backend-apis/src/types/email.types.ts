import { z } from 'zod';
import { instant, pagination, queryBoolean } from '../http/schemas';

/** The provider's message id, which is not a database id. */
export const EmailParams = z.object({ id: z.string().min(1).max(200) });

export const EmailListQuery = z
  .object({
    ...pagination(),
    isProcessed: queryBoolean.optional(),
    fromAddress: z.string().trim().min(1).max(200).optional(),
    startDate: instant.transform((value) => new Date(value)).optional(),
    endDate: instant.transform((value) => new Date(value)).optional(),
  })
  .refine((q) => !q.startDate || !q.endDate || q.startDate <= q.endDate, {
    path: ['endDate'],
    message: 'must not be before startDate',
  });

export const EmailSearchQuery = z.object({ ...pagination(), q: z.string().trim().min(1).max(200) });

export interface EmailFilters extends z.output<typeof EmailListQuery> {
  searchTerm?: string;
}
