/**
 * Unit tests for the pure recurring-transactions helpers (no DB).
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/recurring.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { inCalendarDays, recurringDedupKey, recurringSourceDays } from '../recurring';
import { previousMonthRange } from '../fixed-expense';

test('previousMonthRange is [first of prev month, first of this month)', () => {
  assert.deepEqual(previousMonthRange(new Date('2026-06-01T00:00:00Z'), 'UTC'), {
    $gte: new Date('2026-05-01T00:00:00Z'),
    $lt: new Date('2026-06-01T00:00:00Z'),
  });
});

test('previousMonthRange crosses the year boundary', () => {
  assert.deepEqual(previousMonthRange(new Date('2026-01-01T00:00:00Z'), 'UTC'), {
    $gte: new Date('2025-12-01T00:00:00Z'),
    $lt: new Date('2026-01-01T00:00:00Z'),
  });
});

test('previousMonthRange follows the timezone: June 1 at 02:00 UTC is still May in Santo Domingo', () => {
  assert.deepEqual(previousMonthRange(new Date('2026-06-01T02:00:00Z'), 'America/Santo_Domingo'), {
    $gte: new Date('2026-04-01T04:00:00Z'),
    $lt: new Date('2026-05-01T04:00:00Z'),
  });
});

test('recurringDedupKey is stable and namespaced', () => {
  assert.equal(recurringDedupKey('abc123', '2026-06'), 'recurring:abc123:2026-06');
  assert.notEqual(recurringDedupKey('abc123', '2026-06'), recurringDedupKey('abc123', '2026-07'));
});

/** The days copied on a day, as [first, last]. */
const CASES: [string, string, [string, string] | null][] = [
  ['a normal day copies that day of last month', '2026-06-05', ['2026-05-05', '2026-05-05']],
  ['the last day of February takes January 28 to 31', '2026-02-28', ['2026-01-28', '2026-01-31']],
  ['the last day of a leap February takes January 29 to 31', '2024-02-29', ['2024-01-29', '2024-01-31']],
  ['March 31 has nothing to copy: February is shorter', '2026-03-31', null],
  ['March 30 has nothing to copy', '2026-03-30', null],
  ['March 29 has nothing to copy outside leap years', '2026-03-29', null],
  ['March 28 copies February 28', '2026-03-28', ['2026-02-28', '2026-02-28']],
  ['January 5 copies December 5 of the year before', '2026-01-05', ['2025-12-05', '2025-12-05']],
  ['the last day of a 30-day month takes 30 and 31', '2026-04-30', ['2026-03-30', '2026-03-31']],
];

for (const [name, today, expected] of CASES) {
  test(`recurringSourceDays: ${name}`, () => {
    assert.deepEqual(recurringSourceDays(today), expected && { first: expected[0], last: expected[1] });
  });
}

test('a run queued by an older version copies the same days', () => {
  const older = { userId: 'u', targetYearMonth: '2026-12', sourceStart: '2026-11-15T04:00:00.000Z', sourceEnd: '2026-11-16T04:00:00.000Z' };
  assert.deepEqual(inCalendarDays(older), {
    userId: 'u', targetDay: '2026-12-01', sourceDays: { first: '2026-11-15', last: '2026-11-15' },
  });
});
