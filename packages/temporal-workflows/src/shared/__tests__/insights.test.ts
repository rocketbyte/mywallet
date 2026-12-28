/**
 * Every formula of the insights, with the worked examples of the
 * raise-production-quality design and its "cannot be computed" cases.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/insights.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardUsePct,
  changePct,
  comparisonDays,
  isUnusual,
  paceStatus,
  paidFixedCharges,
  projectedExpenses,
  recurringCharge,
  reservedForFixed,
  safeToSpend,
  savingsRate,
  usualDailyRate,
} from '../insights';

test('savings rate is net over income, and null without income', () => {
  assert.equal(savingsRate(40_000, 30_000), 25);
  assert.equal(savingsRate(30_000, 40_000), -33.3);
  assert.equal(savingsRate(0, 500), null);
});

test('the change is null when there is nothing to compare with', () => {
  assert.equal(changePct(1_200, 1_000), 20);
  assert.equal(changePct(500, 1_000), -50);
  assert.equal(changePct(500, 0), null);
});

const COMPARISONS: [string, string, string, string, string][] = [
  ['a month to date: the same days of the month before', '2026-12-01', '2026-12-27', '2026-11-01', '2026-11-27'],
  ['all of March: all of February', '2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28'],
  ['all of February: as many days of January', '2026-02-01', '2026-02-28', '2026-01-01', '2026-01-28'],
  ['March 1 to 30: February to its last day', '2026-03-01', '2026-03-30', '2026-02-01', '2026-02-28'],
  ['January: December of the year before', '2026-01-01', '2026-01-10', '2025-12-01', '2025-12-10'],
  ['a week: the seven days before it', '2026-12-07', '2026-12-13', '2026-11-30', '2026-12-06'],
  ['a quarter: as many days before it', '2026-04-01', '2026-06-30', '2025-12-31', '2026-03-31'],
];
for (const [name, first, last, previousFirst, previousLast] of COMPARISONS) {
  test(`comparison of ${name}`, () => {
    assert.deepEqual(comparisonDays(first, last), { first: previousFirst, last: previousLast });
  });
}

const day10 = { daysElapsed: 10, daysInMonth: 30, variable: 6_000 };

test('the projection weighs this month against the usual one: worked example', () => {
  assert.equal(projectedExpenses({ ...day10, usualRate: 400 }, 9_000, 5_000), 24_333.33);
});

test('without past months the projection follows the current pace', () => {
  assert.equal(projectedExpenses({ ...day10, usualRate: null }, 9_000, 5_000), 27_000);
});

test('in the first four days there is a projection only with a usual rate', () => {
  const early = { daysElapsed: 4, daysInMonth: 30, variable: 400 };
  assert.equal(projectedExpenses({ ...early, usualRate: null }, 0, 0), null);
  assert.notEqual(projectedExpenses({ ...early, usualRate: 100 }, 0, 0), null);
  assert.notEqual(projectedExpenses({ ...early, daysElapsed: 5, usualRate: null }, 0, 0), null);
});

test('fixed expenses count once, and more posted than committed counts what was posted', () => {
  const quiet = { daysElapsed: 30, daysInMonth: 30, variable: 0, usualRate: null };
  assert.equal(projectedExpenses(quiet, 9_000, 9_000), 9_000);
  assert.equal(projectedExpenses(quiet, 9_000, 9_500), 9_500);
  assert.equal(reservedForFixed(9_000, 5_000), 4_000);
  assert.equal(reservedForFixed(9_000, 9_500), 0);
});

test('the usual rate is per day over the months with data', () => {
  assert.equal(usualDailyRate([{ variable: 3_100, days: 31 }, { variable: 0, days: 30 }]), 3_100 / 61);
  assert.equal(usualDailyRate([]), null);
});

test('safe to spend spreads the balance without the reserve, and is never negative', () => {
  assert.deepEqual(safeToSpend(10_000, 4_000, 12), { total: 6_000, perDay: 500 });
  assert.deepEqual(safeToSpend(3_000, 4_000, 12), { total: 0, perDay: 0 });
});

test('the pace has no status without a budget or a projection', () => {
  assert.equal(paceStatus(100, 0, 0), 'none');
  assert.equal(paceStatus(null, 100, 100), 'none');
  assert.equal(paceStatus(100, 100, 100), 'under');
  assert.equal(paceStatus(115, 100, 100), 'near');
  assert.equal(paceStatus(116, 100, 100), 'over');
});

test('unusual needs a large excess, in proportion and in amount, and two past months', () => {
  const usualGroceries = [9_000, 10_000, 11_000];
  assert.equal(isUnusual(13_000, usualGroceries, 50_000), true);
  assert.equal(isUnusual(12_500, usualGroceries, 50_000), false, 'not over 1.25 times');
  assert.equal(isUnusual(300, [100, 100], 50_000), false, 'large percentage, small amount');
  assert.equal(isUnusual(13_000, [10_000], 50_000), false, 'one past month');
});

const monthly = (amount: number, ...days: string[]) => days.map((day) => ({ day, amount }));

test('a charge that repeats monthly has its next date', () => {
  assert.deepEqual(
    recurringCharge('Netflix', monthly(15, '2026-10-05', '2026-11-05', '2026-12-05'), '2026-12-27'),
    { merchant: 'Netflix', amount: 15, nextExpectedDate: '2027-01-05' },
  );
  const monthEnd = monthly(15, '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30');
  assert.equal(recurringCharge('Rent', monthEnd, '2026-05-02')?.nextExpectedDate, '2026-05-31');
});

test('what is not a monthly charge is not listed', () => {
  const days = ['2026-10-05', '2026-11-05', '2026-12-05'];
  const none = (charges: { day: string; amount: number }[], today = '2026-12-27') =>
    assert.equal(recurringCharge('Shop', charges, today), null);
  none(monthly(15, '2026-11-05', '2026-12-05'));
  none(monthly(15, '2026-10-05', '2026-10-20', '2026-12-05'));
  none(days.map((day, i) => ({ day, amount: 15 + i * 10 })));
  none(monthly(15, ...days), '2027-01-20');
});

test('card use counts a credit balance as nothing owed', () => {
  assert.equal(cardUsePct(25_000, 100_000), 25);
  assert.equal(cardUsePct(-500, 100_000), 0);
  assert.equal(cardUsePct(0, 0), null);
});

test('a fixed charge is paid once: by amount, or by merchant with a close or fixed amount', () => {
  const charge = (merchant: string, amount: number, isFixed = false, category = 'bills') => ({ merchant, amount, isFixed, category });
  const [loan, water, phone, gym] = [charge('Bank', 900, true), charge('Water', 100, true), charge('Phone', 50, true), charge('Gym', 30, true)];
  const [loanEmail, waterBill, phoneBill] = [charge('Loan Payment', 900), charge('Water', 108), charge('Phone', 80, true)];
  const paid = paidFixedCharges(
    [loan, water, phone, gym, { ...loan }],
    [charge('Gym', 12), charge('Shop', 30, false, 'food'), waterBill, phoneBill, loanEmail],
  );
  assert.deepEqual([...paid], [[loan, loanEmail], [water, waterBill], [phone, phoneBill]]);
});
