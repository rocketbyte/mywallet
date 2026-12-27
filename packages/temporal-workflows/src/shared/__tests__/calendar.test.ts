/**
 * Days and months in a timezone. The requirement: openspec tenancy, "Days and months
 * follow the tenant".
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/calendar.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  addDays,
  dayInMonth,
  dayOf,
  daysBetween,
  daysRange,
  isTimezone,
  monthRange,
  moveToDay,
  parseInstant,
  startOfDay,
} from '../calendar';

const SANTO_DOMINGO = 'America/Santo_Domingo';
const NEW_YORK = 'America/New_York';

test('a purchase on November 30 at 21:00 in Santo Domingo counts in November', () => {
  const purchase = new Date('2026-12-01T01:00:00Z');
  assert.equal(dayOf(purchase, SANTO_DOMINGO), '2026-11-30');
  const november = monthRange(2026, 11, SANTO_DOMINGO);
  const december = monthRange(2026, 12, SANTO_DOMINGO);
  assert.ok(purchase >= november.$gte && purchase < november.$lt);
  assert.ok(purchase < december.$gte);
});

test('every hour of a March with a clock change is in exactly one day of it', () => {
  const march = monthRange(2026, 3, NEW_YORK);
  assert.equal(march.$gte.toISOString(), '2026-03-01T05:00:00.000Z');
  assert.equal(march.$lt.toISOString(), '2026-04-01T04:00:00.000Z');
  assert.equal((march.$lt.getTime() - march.$gte.getTime()) / 3_600_000, 31 * 24 - 1);

  for (let t = march.$gte.getTime(); t < march.$lt.getTime(); t += 3_600_000) {
    const instant = new Date(t);
    const day = dayOf(instant, NEW_YORK);
    assert.match(day, /^2026-03-/);
    const range = daysRange(day, day, NEW_YORK);
    assert.ok(instant >= range.$gte && instant < range.$lt, instant.toISOString());
  }
});

test('a day without midnight starts at its first instant', () => {
  // Santiago moves its clock from 00:00 to 01:00 on September 6, 2026.
  const start = startOfDay('2026-09-06', 'America/Santiago');
  assert.equal(dayOf(start, 'America/Santiago'), '2026-09-06');
  assert.equal(dayOf(new Date(start.getTime() - 1), 'America/Santiago'), '2026-09-05');
});

test('day arithmetic crosses months, years and leap days', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(daysBetween('2026-02-27', '2026-03-02'), 3);
  assert.equal(dayInMonth('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(dayInMonth('2026-01-15', -1, 31), '2025-12-31');
});

test('moving to another day keeps the time of day, across a clock change too', () => {
  const nineInFebruary = new Date('2026-02-10T14:30:15.250Z');
  assert.equal(moveToDay(nineInFebruary, '2026-03-10', NEW_YORK).toISOString(), '2026-03-10T13:30:15.250Z');
});

test('only IANA names are timezones', () => {
  for (const valid of [SANTO_DOMINGO, 'UTC', 'America/Argentina/Buenos_Aires']) assert.ok(isTimezone(valid), valid);
  for (const invalid of ['Santo Domingo', '', '-04:00', '+04:00', 'America/Nowhere', '../UTC'])
    assert.ok(!isTimezone(invalid), invalid);
});

test('a date without an offset is read on the tenant’s clock', () => {
  const read = (text: string) => parseInstant(text, SANTO_DOMINGO)?.toISOString();
  assert.equal(read('2026-11-30T21:00:00'), '2026-12-01T01:00:00.000Z');
  assert.equal(read('2026-11-30 21:00'), '2026-12-01T01:00:00.000Z');
  assert.equal(read('2026-11-30'), '2026-11-30T16:00:00.000Z', 'a day alone is its noon');
  assert.equal(read('2026-11-30T21:00:00Z'), '2026-11-30T21:00:00.000Z');
  assert.equal(read('2026-11-30T21:00:00-05:00'), '2026-12-01T02:00:00.000Z');
  for (const invalid of ['yesterday', '2026-02-30', '2026-13-01', '']) assert.equal(read(invalid), undefined, invalid);
});
