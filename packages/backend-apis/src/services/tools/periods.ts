/** Which earlier days a period is compared with, and how many days, weeks or months it has. Pure. */
import { addDays, dayInMonth, daysBetween, monthDays, monthOf, type Day } from '../../../../temporal-workflows/src/shared/calendar';

export interface Period {
  startDate: Day;
  endDate: Day;
}

const monthEnd = (day: Day) => dayInMonth(day, 0, 31);
const dayNumber = (day: Day) => Number(day.slice(8));

/**
 * The period just before, as long as this one. Whole months are compared with as many
 * whole months, and the start of a month with the same days of the month before.
 */
export function previousPeriod({ startDate, endDate }: Period): Period {
  if (dayNumber(startDate) === 1) {
    const [from, to] = [monthOf(startDate), monthOf(endDate)];
    const months = (to.year - from.year) * 12 + to.month - from.month + 1;
    const lastDay = endDate === monthEnd(endDate) ? 31 : dayNumber(endDate);
    return { startDate: dayInMonth(startDate, -months, 1), endDate: dayInMonth(endDate, -months, lastDay) };
  }
  const length = daysBetween(startDate, endDate) + 1;
  return { startDate: addDays(startDate, -length), endDate: addDays(endDate, -length) };
}

/** The same days a year before. The end of February stays its end. */
export function yearBefore({ startDate, endDate }: Period): Period {
  return {
    startDate: dayInMonth(startDate, -12, dayNumber(startDate)),
    endDate: dayInMonth(endDate, -12, endDate === monthEnd(endDate) ? 31 : dayNumber(endDate)),
  };
}

/** Half a month counts as half, so that a month that has just begun does not lower an average. */
export function lengthIn(unit: 'day' | 'week' | 'month', { startDate, endDate }: Period): number {
  const days = daysBetween(startDate, endDate) + 1;
  if (unit === 'day') return days;
  if (unit === 'week') return days / 7;
  let months = 0;
  for (let first = startDate; first <= endDate; first = addDays(monthEnd(first), 1)) {
    const last = monthEnd(first) < endDate ? monthEnd(first) : endDate;
    const { year, month } = monthOf(first);
    months += (daysBetween(first, last) + 1) / monthDays(year, month).count;
  }
  return months;
}
