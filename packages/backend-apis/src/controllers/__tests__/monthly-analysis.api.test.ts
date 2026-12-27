/**
 * API and service tests for the monthly note endpoints.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/monthly-analysis.api.test.ts
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import mongoose from 'mongoose';

import { startTestApi, type TestApi } from '../../__tests__/support/test-api';
import { MonthlyAnalysisService } from '../../services/monthly-analysis.service';
import { MonthlyAnalysis, Tenant, TenantMembership } from '../../../../temporal-workflows/src/models';

let api: TestApi;
const service = new MonthlyAnalysisService();
const USER = String(new mongoose.Types.ObjectId());

before(async () => {
  api = await startTestApi();
});

after(() => api.stop());

beforeEach(async () => {
  await MonthlyAnalysis.deleteMany({});
});

test('getMonthly returns 400 on out-of-range month', async () => {
  const res = await api.call('GET', '/analyses/monthly?year=2026&month=13', undefined, { user: USER });
  assert.equal(res.status, 400);
});

test('getMonthly returns 400 on missing params', async () => {
  assert.equal((await api.call('GET', '/analyses/monthly', undefined, { user: USER })).status, 400);
});

test('runMonthly returns 403 for a non-owner', async () => {
  const member = String(new mongoose.Types.ObjectId());
  const wallet = await Tenant.create({ primaryUserId: USER });
  await TenantMembership.create({ tenantId: wallet._id, userId: member, invitedBy: USER });
  const res = await api.call('POST', '/analyses/monthly/run', {}, { user: member, wallet: String(wallet._id) });
  assert.equal(res.status, 403);
});

test('runMonthly returns 400 for an owner with an out-of-range month', async () => {
  const res = await api.call('POST', '/analyses/monthly/run', { month: 13 }, { user: USER });
  assert.equal(res.status, 400);
});

async function seedNote(year: number, month: number, note: string) {
  await MonthlyAnalysis.create({
    userId: USER, year, month, currency: 'USD',
    inputs: { dailyCount: 0, totals: { income: 0, expenses: 0, net: 0 }, balance: 0, budgetSnapshot: null, sourceHash: 'h' },
    note, modelMeta: { model: 'm', promptVersion: 1, tokensIn: 0, tokensOut: 0 }, status: 'ready',
  });
}

test('service.getLatest returns null when the tenant has no note', async () => {
  assert.equal(await service.getLatest(USER), null);
});

test('service.getLatest returns the most-recent (year, month)', async () => {
  await seedNote(2026, 4, 'april');
  await seedNote(2026, 5, 'may');
  await seedNote(2025, 12, 'last december');
  const latest = await service.getLatest(USER);
  assert.equal(latest!.note, 'may');
  assert.equal(latest!.year, 2026);
  assert.equal(latest!.month, 5);
});

test('service.getByMonth returns the requested month or null', async () => {
  await seedNote(2026, 5, 'may');
  const hit = await service.getByMonth(USER, 2026, 5);
  assert.equal(hit!.note, 'may');
  const miss = await service.getByMonth(USER, 2026, 6);
  assert.equal(miss, null);
});

test('service read is scoped to the caller (no cross-tenant leak)', async () => {
  await seedNote(2026, 5, 'mine');
  const other = await service.getByMonth('someone-else', 2026, 5);
  assert.equal(other, null);
});
