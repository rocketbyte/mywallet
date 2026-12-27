/**
 * Unit tests for the alert-preference resolver/validator helpers (no DB).
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/types/__tests__/alert-preferences.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { UpdateMeSchema, resolveAlertPreferences } from '../auth.types';

test('resolveAlertPreferences defaults every key to true when unset', () => {
  assert.deepEqual(resolveAlertPreferences(undefined), {
    overBudget: true, largeTransaction: true, lowBalance: true, weeklySummary: true,
  });
  assert.deepEqual(resolveAlertPreferences(null), {
    overBudget: true, largeTransaction: true, lowBalance: true, weeklySummary: true,
  });
});

test('resolveAlertPreferences reports only explicit false as off', () => {
  assert.deepEqual(resolveAlertPreferences({ overBudget: false }), {
    overBudget: false, largeTransaction: true, lowBalance: true, weeklySummary: true,
  });
});

const patch = (alertPreferences: unknown) => UpdateMeSchema.safeParse({ alertPreferences });

test('a preferences patch may be partial, and unknown keys are dropped', () => {
  assert.deepEqual(patch({ overBudget: false, bogus: true }).data?.alertPreferences, { overBudget: false });
});

test('a preferences patch rejects non-boolean values and non-objects', () => {
  for (const invalid of [{ overBudget: 'no' }, [], 'x', null]) {
    assert.equal(patch(invalid).success, false, JSON.stringify(invalid));
  }
});
