/**
 * What the daily analysis flags without a model (openspec transaction-analysis,
 * "Anomalies are found in code").
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/anomalies.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAnomalies } from '../anomalies';

const charge = (merchant: string, amount: number, time: string, transactionType: 'debit' | 'credit' = 'debit') => ({
  merchant,
  amount,
  transactionType,
  transactionDate: `2026-12-26T${time}:00.000Z`,
});
const kinds = (charges: ReturnType<typeof charge>[], history: [string, number[]][]) =>
  findAnomalies(charges, new Map(history)).map((a) => `${a.kind} ${a.merchant}`);

test('the same merchant and amount within 10 minutes is a possible duplicate', () => {
  const past: [string, number[]][] = [['Bravo', [900]]];
  assert.deepEqual(kinds([charge('Bravo', 950, '15:04'), charge('Bravo', 950, '15:00')], past), ['possible_duplicate Bravo']);
  assert.deepEqual(kinds([charge('Bravo', 950, '15:00'), charge('Bravo', 950, '15:10')], past), ['possible_duplicate Bravo']);
  assert.deepEqual(kinds([charge('Bravo', 950, '15:00'), charge('Bravo', 950, '15:11')], past), []);
  assert.deepEqual(kinds([charge('Bravo', 950, '15:00'), charge('Bravo', 951, '15:01')], past), []);
});

test('over 3 times the merchant’s median is a large amount', () => {
  const [large] = findAnomalies([charge('Uber', 1_000, '10:00')], new Map([['Uber', [200, 300, 5_000]]]));
  assert.deepEqual(large, { kind: 'large_amount', merchant: 'Uber', amount: 1_000, usual: 300 });
  assert.deepEqual(kinds([charge('Uber', 900, '10:00')], [['Uber', [300]]]), []);
});

test('a merchant without earlier charges is new, once; income is never an anomaly', () => {
  assert.deepEqual(kinds([charge('Gym', 50, '10:00'), charge('Gym', 20, '18:00'), charge('Job', 900, '09:00', 'credit')], []), [
    'new_merchant Gym',
  ]);
});
