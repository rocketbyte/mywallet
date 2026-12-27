import { z } from 'zod';

/** Schemas shared by several endpoints. */

export const MAX_AMOUNT = 1e10;

export const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'must be an id');

export const IdParams = z.object({ id: objectId });

/** A calendar day that exists, as `YYYY-MM-DD`. */
export const calendarDay = z.string().refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'must be a date formatted YYYY-MM-DD');

/** An instant, such as `2026-12-01T21:00:00Z`. A day alone means its start in UTC. */
export const instant = z
  .string()
  .max(40)
  .refine(
    (value) => !Number.isNaN(Date.parse(value)) && calendarDay.safeParse(value.slice(0, 10)).success,
    'must be an ISO 8601 date',
  );

/** `true` or `false` in a query string; anything else is rejected, not ignored. */
export const queryBoolean = z
  .enum(['true', 'false'], { message: "must be 'true' or 'false'" })
  .transform((value) => value === 'true');

export const currencyCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/, 'must be a three-letter currency code')
  .transform((value) => value.toUpperCase());

/** `limit` above the maximum is lowered to it, as it always was. */
export function pagination(defaultLimit = 50, maxLimit = 200) {
  return {
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .default(defaultLimit)
      .transform((value) => Math.min(value, maxLimit)),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  };
}

/** Rejects a range that ends before it starts. For schemas with both days. */
export function orderedDays(range: { startDate?: string; endDate?: string }): boolean {
  return !range.startDate || !range.endDate || range.startDate <= range.endDate;
}

export const ORDERED_DAYS_ISSUE = {
  path: ['endDate'],
  message: 'must not be before startDate',
};

/** An email address, trimmed and in lower case, as it is stored. */
export const emailAddress = z.string().trim().toLowerCase().max(254).email('must be an email address');
