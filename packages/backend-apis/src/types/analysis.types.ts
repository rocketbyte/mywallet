import { z } from 'zod';
import { calendarDay, orderedDays, pagination } from '../http/schemas';

const year = z.number().int().min(2000).max(2100);
const month = z.number().int().min(1).max(12);

export const AnalysisListQuery = z
  .object({ ...pagination(30, 100), from: calendarDay.optional(), to: calendarDay.optional() })
  .refine((q) => orderedDays({ startDate: q.from, endDate: q.to }), {
    path: ['to'],
    message: 'must not be before from',
  });

export const RunAnalysisSchema = z.object({ analysisDate: calendarDay.optional() });

export const MonthlyAnalysisQuery = z.object({
  year: z.coerce.number().pipe(year),
  month: z.coerce.number().pipe(month),
});

export const RunMonthlyAnalysisSchema = z.object({
  year: year.nullish().transform((value) => value ?? undefined),
  month: month.nullish().transform((value) => value ?? undefined),
});
