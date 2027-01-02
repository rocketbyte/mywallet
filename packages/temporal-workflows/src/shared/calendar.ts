/**
 * Calendar days and months in a timezone: the only place that converts between them
 * and instants. Pure, so workflow code may import it.
 */

/** A calendar day as `YYYY-MM-DD`; plain string comparison orders them. */
export type Day = string;

/** A half-open range of instants, ready for a MongoDB query. */
export interface InstantRange {
  $gte: Date;
  $lt: Date;
}

const DAY_MS = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

function formatIn(timezone: string): Intl.DateTimeFormat {
  let format = formats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formats.set(timezone, format);
  }
  return format;
}

/** True for an IANA name such as `America/Santo_Domingo`; an offset is not one. */
export function isTimezone(value: string): boolean {
  // MongoDB, which also groups by day, only knows names with their capitals.
  if (!/^[A-Z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;
  try {
    formatIn(value);
    return true;
  } catch {
    return false;
  }
}

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

const toDay = (utc: Date): Day => utc.toISOString().slice(0, 10);

/** What a clock in the timezone shows at the instant, held in a Date's UTC fields. */
function clockAt(instant: Date, timezone: string): Date {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatIn(timezone).formatToParts(instant)) parts[type] = Number(value);
  const ms = ((instant.getTime() % 1000) + 1000) % 1000;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, ms));
}

/**
 * The instant a clock in the timezone shows `clock` (held in its UTC fields). A time
 * shown twice is the first one; a time the clock skips is moved past the gap.
 */
function instantOf(clock: Date, timezone: string): Date {
  const time = clock.getTime();
  const candidates = [time - DAY_MS, time + DAY_MS]
    .map((near) => time - (clockAt(new Date(near), timezone).getTime() - near))
    .sort((a, b) => a - b);
  const exact = candidates.find((t) => clockAt(new Date(t), timezone).getTime() === time);
  return new Date(exact ?? candidates[1]);
}

export function dayOf(instant: Date | string, timezone: string): Day {
  return toDay(clockAt(new Date(instant), timezone));
}

/** What a clock in the timezone shows at the instant, as `HH:mm`. */
export function timeOf(instant: Date, timezone: string): string {
  return clockAt(instant, timezone).toISOString().slice(11, 16);
}

/** The first instant of the day in the timezone. */
export function startOfDay(day: Day, timezone: string): Date {
  return instantOf(new Date(`${day}T00:00:00Z`), timezone);
}

/** Every instant from the first day through the last, both included. */
export function daysRange(first: Day, last: Day, timezone: string): InstantRange {
  return { $gte: startOfDay(first, timezone), $lt: startOfDay(addDays(last, 1), timezone) };
}

export function addDays(day: Day, days: number): Day {
  return toDay(new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS));
}

/** Days from `from` to `to`; 0 when they are the same day. */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** `dayOfMonth` in the month `offset` months after `day`'s, or that month's last day. */
export function dayInMonth(day: Day, offset: number, dayOfMonth: number): Day {
  const { year, month } = monthOf(day);
  const lastDay = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
  return toDay(new Date(Date.UTC(year, month - 1 + offset, Math.min(dayOfMonth, lastDay))));
}

/** The year and the month (1-12) of a day. */
export function monthOf(day: Day): { year: number; month: number } {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) };
}

export function monthDays(year: number, month: number): { first: Day; last: Day; count: number } {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prefix = `${pad(year, 4)}-${pad(month)}`;
  return { first: `${prefix}-01`, last: `${prefix}-${pad(count)}`, count };
}

export function monthRange(year: number, month: number, timezone: string): InstantRange {
  const { first, last } = monthDays(year, month);
  return daysRange(first, last, timezone);
}

/** The same time of day on another day, in the timezone. */
export function moveToDay(instant: Date, day: Day, timezone: string): Date {
  const clock = clockAt(instant, timezone);
  return instantOf(new Date(`${day}T${clock.toISOString().slice(11)}`), timezone);
}

/**
 * Reads an ISO 8601 date and time. Without an offset it is the timezone's own clock,
 * and a day alone is its noon. Null when the text is not a date.
 */
export function parseInstant(text: string, timezone: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(text.trim());
  if (!match) return null;
  const [, day, time = '12:00', seconds = ':00', offset] = match;
  const clock = new Date(`${day}T${time}${seconds}Z`);
  if (Number.isNaN(clock.getTime()) || toDay(clock) !== day) return null;
  if (!offset || !match[2]) return instantOf(clock, timezone);
  const sign = offset[0] === '-' ? -1 : 1;
  const digits = offset.replace(/\D/g, '');
  const minutes = digits ? sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))) : 0;
  return new Date(clock.getTime() - minutes * 60_000);
}
