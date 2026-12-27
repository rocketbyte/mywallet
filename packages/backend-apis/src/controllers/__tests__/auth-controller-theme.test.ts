/**
 * Tests for the user UI-theme preference on the AuthController:
 * `PATCH /me` validation + persistence, and `GET /me` round-tripping the
 * stored value. Theme follows the user across devices, so it lives on the
 * user record rather than in client storage. An absent preference means light.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/auth-controller-theme.test.ts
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

async function seedUser(fields?: { theme?: string; language?: string }) {
  const doc = await User.create({
    authUid: 'uid-A',
    identities: [{ provider: 'firebase', subject: 'uid-A' }],
    email: 'dulce@example.com',
    emailVerified: true,
    ...(fields ?? {}),
  });
  return String(doc._id);
}

test('GET /me omits theme when the user has never chosen one (light default)', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('GET', '/me', undefined, { user: id });
  assert.equal(status, 200);
  assert.equal(body.user.theme, undefined);
});

test('PATCH /me persists a supported theme and returns the updated user', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('PATCH', '/me', { theme: 'dark' }, { user: id });

  assert.equal(status, 200);
  assert.equal(body.user.theme, 'dark');

  const stored = await User.findById(id).lean();
  assert.equal(stored!.theme, 'dark');
});

test('GET /me round-trips a stored theme', async () => {
  const id = await seedUser({ theme: 'dark' });
  const { body } = await api.call('GET', '/me', undefined, { user: id });
  assert.equal(body.user.theme, 'dark');
});

test('PATCH /me switches dark back to light', async () => {
  const id = await seedUser({ theme: 'dark' });
  const { status, body } = await api.call('PATCH', '/me', { theme: 'light' }, { user: id });

  assert.equal(status, 200);
  assert.equal(body.user.theme, 'light');
  const stored = await User.findById(id).lean();
  assert.equal(stored!.theme, 'light');
});

test('PATCH /me rejects an unsupported theme with 400 and persists nothing', async () => {
  const id = await seedUser({ theme: 'dark' });
  const { status } = await api.call('PATCH', '/me', { theme: 'solarized' }, { user: id });

  assert.equal(status, 400);
  const stored = await User.findById(id).lean();
  assert.equal(stored!.theme, 'dark', 'rejected update left the prior value intact');
});

test('PATCH /me updates theme without disturbing language, and vice versa', async () => {
  const id = await seedUser({ language: 'es' });

  // Set theme only — language must survive untouched.
  {
    const { status, body } = await api.call('PATCH', '/me', { theme: 'dark' }, { user: id });
    assert.equal(status, 200);
    assert.equal(body.user.theme, 'dark');
    assert.equal(body.user.language, 'es');
  }

  // Set language only — theme must survive untouched.
  {
    const { status, body } = await api.call('PATCH', '/me', { language: 'en' }, { user: id });
    assert.equal(status, 200);
    assert.equal(body.user.language, 'en');
    assert.equal(body.user.theme, 'dark');
  }
});

test('PATCH /me can set language and theme together', async () => {
  const id = await seedUser();
  const { status, body } = await api.call('PATCH', '/me', { language: 'es', theme: 'dark' }, { user: id });

  assert.equal(status, 200);
  assert.equal(body.user.language, 'es');
  assert.equal(body.user.theme, 'dark');
});
