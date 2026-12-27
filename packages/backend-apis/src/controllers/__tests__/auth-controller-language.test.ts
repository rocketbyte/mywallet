/**
 * Tests for the user UI-language preference on the AuthController:
 * `PATCH /me` validation + persistence, and `GET /me` round-tripping the
 * stored value. Language follows the user across devices, so it lives on the
 * user record rather than in client storage.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/auth-controller-language.test.ts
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

async function seedUser(language?: string) {
  const doc = await User.create({
    authUid: 'uid-A',
    identities: [{ provider: 'firebase', subject: 'uid-A' }],
    email: 'dulce@example.com',
    emailVerified: true,
    ...(language ? { language } : {}),
  });
  return String(doc._id);
}

test('GET /me omits language when the user has never chosen one', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('GET', '/me', undefined, { user: id });
  assert.equal(status, 200);
  assert.equal(body.user.language, undefined);
});

test('PATCH /me persists a supported language and returns the updated user', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('PATCH', '/me', { language: 'es' }, { user: id });

  assert.equal(status, 200);
  assert.equal(body.user.language, 'es');

  const stored = await User.findById(id).lean();
  assert.equal(stored!.language, 'es');
});

test('GET /me round-trips a stored language', async () => {
  const id = await seedUser('es');
  const { body } = await api.call('GET', '/me', undefined, { user: id });
  assert.equal(body.user.language, 'es');
});

test('PATCH /me rejects an unsupported language with 400 and persists nothing', async () => {
  const id = await seedUser('en');
  const { status } = await api.call('PATCH', '/me', { language: 'fr' }, { user: id });

  assert.equal(status, 400);
  const stored = await User.findById(id).lean();
  assert.equal(stored!.language, 'en', 'rejected update left the prior value intact');
});

test('PATCH /me with no language field is a 400', async () => {
  const id = await seedUser();
  const { status } = await api.call('PATCH', '/me', {}, { user: id });
  assert.equal(status, 400);
});
