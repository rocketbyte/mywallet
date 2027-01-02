/** How figures, days and names are written in an answer. Pure. */
import { localizedCategoryLabel } from '../../../../temporal-workflows/src/shared/categories';
import { addDays, dayInMonth, type Day } from '../../../../temporal-workflows/src/shared/calendar';
import { daysOfPeriod } from '../tools/filters';
import type { Language } from './language';

/** With a sign that is of one currency only: the app reads it to write the amount its own way. */
const SIGNS: Record<string, string> = { DOP: 'RD$', USD: 'US$', MXN: 'MX$', COP: 'COL$', CAD: 'CA$', BRL: 'R$', EUR: '€', GBP: '£' };
const exact = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LOCALES = { en: 'en-US', es: 'es' };

export function money(amount: number, currency: string): string {
  return `${amount < 0 ? '-' : ''}${SIGNS[currency] ?? `${currency} `}${exact.format(Math.abs(amount))}`;
}

/** Names and notes come from banks and people: nothing in them may look like a list or like emphasis. */
export function plain(text: string): string {
  const line = text.replace(/[*_`\s]+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const written = (day: Day, language: Language, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(LOCALES[language], { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

export const dayText = (day: Day, language: Language, month: 'long' | 'short' = 'long') =>
  written(day, language, { day: 'numeric', month, year: 'numeric' });
export const monthText = (day: Day, language: Language) => written(day, language, { month: 'long', year: 'numeric' });

/** `in May 2026`, `so far in June 2026`, `el 12 de junio de 2026`: always with its year. */
export function periodPhrase(text: string, today: Day, language: Language): string {
  const { startDate: start, endDate: end } = daysOfPeriod(text);
  const isEn = language === 'en';
  const day = (value: Day) => dayText(value, language);
  if (!start && !end) return isEn ? 'in everything recorded' : 'en todo lo registrado';
  if (!end) return `${isEn ? 'since' : 'desde el'} ${day(start!)}`;
  if (!start) return `${isEn ? 'until' : 'hasta el'} ${day(end)}`;
  if (start === end) {
    if (start === today) return `${isEn ? 'today' : 'hoy'} (${day(start)})`;
    if (start === addDays(today, -1)) return `${isEn ? 'yesterday' : 'ayer'} (${day(start)})`;
    return `${isEn ? 'on' : 'el'} ${day(start)}`;
  }
  const isUnfinished = start <= today && end >= today;
  const soFar = (name: string) => (isUnfinished ? `${isEn ? 'so far in' : 'en lo que va de'} ${name}` : `${isEn ? 'in' : 'en'} ${name}`);
  const monthEnd = dayInMonth(start, 0, 31);
  if (start.endsWith('-01') && end <= monthEnd && (end === monthEnd || isUnfinished)) return soFar(monthText(start, language));
  const yearEnd = `${start.slice(0, 4)}-12-31`;
  if (start.endsWith('-01-01') && end <= yearEnd && (end === yearEnd || isUnfinished)) return soFar(start.slice(0, 4));
  return isEn ? `from ${day(start)} to ${day(end)}` : `del ${day(start)} al ${day(end)}`;
}

const WEEKDAYS_ES: Record<string, string> = {
  monday: 'lunes', tuesday: 'martes', wednesday: 'miércoles', thursday: 'jueves', friday: 'viernes', saturday: 'sábado', sunday: 'domingo',
};
const SOURCES: Record<Language, Record<string, string>> = {
  en: { email: 'from email', sms: 'from SMS', manual: 'entered by hand', chat: 'from the chat', recurring: 'recurring' },
  es: { email: 'por correo', sms: 'por SMS', manual: 'a mano', chat: 'por el chat', recurring: 'recurrentes' },
};
const PAID_WITH: Record<Language, Record<string, string>> = {
  en: { card: 'by card', other: 'without a card' },
  es: { card: 'con tarjeta', other: 'sin tarjeta' },
};

/** What a group is called. */
export function groupName(dimension: string, key: string, language: Language): string {
  switch (dimension) {
    case 'day':
      return dayText(key, language);
    case 'week':
      return `${language === 'en' ? 'week of' : 'semana del'} ${dayText(key, language)}`;
    case 'month':
      return monthText(`${key}-01`, language);
    case 'weekday':
      return language === 'es' ? (WEEKDAYS_ES[key] ?? key) : capital(key);
    case 'category':
      return localizedCategoryLabel(key, language);
    case 'source':
      return SOURCES[language][key] ?? key;
    case 'paidWith':
      return PAID_WITH[language][key] ?? key;
    default:
      return plain(key);
  }
}

/** The filters, so that a misunderstood question can be noticed. */
export function filtersText(filters: Record<string, unknown> | undefined, currency: string, language: Language): string {
  const isEn = language === 'en';
  const write: Record<string, (value: never) => string> = {
    merchant: plain,
    categories: (keys: string[]) => keys.map((key) => localizedCategoryLabel(key, language)).join(', '),
    text: (value: string) => `“${plain(value)}”`,
    minAmount: (value: number) => `${isEn ? 'from' : 'desde'} ${money(value, currency)}`,
    maxAmount: (value: number) => `${isEn ? 'up to' : 'hasta'} ${money(value, currency)}`,
    source: (key: string) => SOURCES[language][key] ?? key,
    paidWith: (key: string) => PAID_WITH[language][key] ?? key,
    isFixed: (value: boolean) => (isEn ? (value ? 'fixed' : 'not fixed') : value ? 'fijos' : 'no fijos'),
    needsReview: (value: boolean) => (isEn ? (value ? 'to review' : 'reviewed') : value ? 'por revisar' : 'revisadas'),
  };
  const parts = Object.entries(filters ?? {}).map(([name, value]) => (Object.hasOwn(write, name) ? write[name](value as never) : `${name}: ${plain(String(value))}`));
  return parts.length > 0 ? ` (${parts.join('; ')})` : '';
}
