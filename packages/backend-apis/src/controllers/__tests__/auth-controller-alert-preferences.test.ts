/**
 * Tests for per-account alert preferences on the AuthController:
 * `GET /me` resolves defaults (all on), `PATCH /me` merges a partial patch and
 * validates booleans. Preferences follow the account, so they live on the user
 * record. An unset key means the alert is enabled (the switches default on).
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/auth-controller-alert-preferences.test.ts
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { startTestApi, type TestApi } from '../../__tests__/support/test-api';
import { User } from '../../../../temporal-workflows/src/models';

let api: TestApi;

before(async () => {
  api = await startTestApi();
});

after(() => api.stop());

beforeEach(async () => {
  await User.deleteMany({});
});

async function seedUser(fields?: Record<string, unknown>) {
  const doc = await User.create({
    authUid: 'uid-A',
    identities: [{ provider: 'firebase', subject: 'uid-A' }],
    email: 'dulce@example.com',
    emailVerified: true,
    ...(fields ?? {}),
  });
  return String(doc._id);
}

const ALL_ON = { overBudget: true, largeTransaction: true, lowBalance: true, weeklySummary: true };

test('GET /me resolves all preferences on when never set', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('GET', '/me', undefined, { user: id });
  assert.equal(status, 200);
  assert.deepEqual(body.user.alertPreferences, ALL_ON);
});

test('PATCH /me merges a partial patch, leaving other keys on', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('PATCH', '/me', { alertPreferences: { overBudget: false } }, { user: id });

  assert.equal(status, 200);
  assert.deepEqual(body.user.alertPreferences, {
    overBudget: false, largeTransaction: true, lowBalance: true, weeklySummary: true,
  });

  const stored = await User.findById(id).lean();
  assert.equal(stored!.alertPreferences!.overBudget, false);
});

test('PATCH /me merges successive patches without clobbering earlier keys', async () => {
  const id = await seedUser();

  await api.call('PATCH', '/me', { alertPreferences: { overBudget: false } }, { user: id });
  const { body } = await api.call('PATCH', '/me', { alertPreferences: { weeklySummary: false } }, { user: id });

  assert.deepEqual(body.user.alertPreferences, {
    overBudget: false, largeTransaction: true, lowBalance: true, weeklySummary: false,
  });
});

test('PATCH /me rejects a non-boolean preference with 400 and persists nothing', async () => {
  const id = await seedUser({ alertPreferences: { overBudget: false } });
  const { status } = await api.call('PATCH', '/me', { alertPreferences: { overBudget: 'nope' } }, { user: id });

  assert.equal(status, 400);
  const stored = await User.findById(id).lean();
  assert.equal(stored!.alertPreferences!.overBudget, false, 'rejected update left the prior value intact');
});

test('PATCH /me updates alertPreferences without disturbing theme', async () => {
  const id = await seedUser({ theme: 'dark' });
  const { body } = await api.call('PATCH', '/me', { alertPreferences: { lowBalance: false } }, { user: id });

  assert.equal(body.user.theme, 'dark');
  assert.equal(body.user.alertPreferences.lowBalance, false);
});
