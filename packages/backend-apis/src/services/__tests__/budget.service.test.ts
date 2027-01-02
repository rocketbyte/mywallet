/**
 * Service tests for the budget capability: carry-forward resolution, live
 * spent/balance computation, and tenant scoping.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/budget.service.test.ts
 *
 * Backed by mongodb-memory-server. `getCurrent` resolves against the real
 * "now", so the fixtures are anchored relative to the current month.
 */
import 'reflect-metadata';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { BudgetService } from '../budget.service';
import { TOOL_EXECUTORS } from '../chat/chat.tools';
import { maskBudgetForMember } from '../../utils/budget-visibility';
import { Budget, Tenant, Transaction } from '../../../../temporal-workflows/src/models';

const service = new BudgetService();
const USER = 'user-budget';
const TENANT_USER = new mongoose.Types.ObjectId().toString();

let mongod: MongoMemoryServer;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Budget.deleteMany({});
  await Transaction.deleteMany({});
});

const now = new Date();
const CUR_YEAR = now.getFullYear();
const CUR_MONTH = now.getMonth() + 1; // 1-based
// Previous calendar month relative to now.
const prev = new Date(CUR_YEAR, CUR_MONTH - 2, 1);
const PREV_YEAR = prev.getFullYear();
const PREV_MONTH = prev.getMonth() + 1;

async function seedBudget(year: number, month: number, cats: Record<string, number>) {
  const categories = Object.entries(cats).map(([category, budgetAmount]) => ({
    category,
    budgetAmount,
    spentAmount: 0,
    transactionCount: 0,
  }));
  const totalBudget = categories.reduce((s, c) => s + c.budgetAmount, 0);
  await Budget.create({ userId: USER, year, month, totalBudget, categories });
}

async function seedDebit(year: number, month: number, category: string, amount: number) {
  await Transaction.create({
    userId: USER,
    transactionDate: new Date(year, month - 1, 15, 12, 0, 0),
    merchant: 'Test',
    amount,
    currency: 'USD',
    category,
    transactionType: 'debit',
    emailId: `e-${Math.random()}`,
  });
}

test('getCurrent returns null when the user has never set a budget', async () => {
  assert.equal(await service.getCurrent(USER), null);
});

test('getCurrent carries last month forward with current-month spent', async () => {
  await seedBudget(PREV_YEAR, PREV_MONTH, { Food: 500, Travel: 300 });
  // Spending lands in the CURRENT month, not the budget's month.
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 220);
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Travel', 80);

  const dto = await service.getCurrent(USER);
  assert.ok(dto);
  assert.equal(dto.isCarriedForward, true);
  assert.equal(dto.year, CUR_YEAR);
  assert.equal(dto.month, CUR_MONTH);
  assert.equal(dto.totalBudget, 800);
  assert.equal(dto.totalSpent, 300);
  assert.equal(dto.balance, 500);
  const food = dto.categories.find((c) => c.category === 'Food');
  assert.equal(food!.budget, 500);
  assert.equal(food!.spent, 220);
  assert.equal(food!.transactionCount, 1);
});

test('persisting the current month replaces the carried base', async () => {
  await seedBudget(PREV_YEAR, PREV_MONTH, { Food: 500 });
  const carried = await service.getCurrent(USER);
  assert.equal(carried!.isCarriedForward, true);

  await service.upsert(USER, {
    year: CUR_YEAR,
    month: CUR_MONTH,
    categories: [{ category: 'Food', budget: 700 }],
  });

  const fresh = await service.getCurrent(USER);
  assert.equal(fresh!.isCarriedForward, false);
  assert.equal(fresh!.totalBudget, 700);
});

test('balance goes negative when overspent', async () => {
  await seedBudget(CUR_YEAR, CUR_MONTH, { Food: 500 });
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 530);

  const dto = await service.getCurrent(USER);
  assert.equal(dto!.totalSpent, 530);
  assert.equal(dto!.balance, -30);
});

test('upsert backfills spent for the target month', async () => {
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 200);
  const dto = await service.upsert(USER, {
    year: CUR_YEAR,
    month: CUR_MONTH,
    categories: [{ category: 'Food', budget: 500 }],
  });
  const food = dto.categories.find((c) => c.category === 'Food');
  assert.equal(food!.spent, 200);
  assert.equal(dto.balance, 300);
});

test('getCurrent is scoped to the caller (no cross-tenant leak)', async () => {
  await seedBudget(CUR_YEAR, CUR_MONTH, { Food: 500 });
  assert.equal(await service.getCurrent('someone-else'), null);
});

test('totalSpent counts unbudgeted categories so remaining money is correct', async () => {
  await seedBudget(CUR_YEAR, CUR_MONTH, { Food: 500 });
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 100);
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Travel', 250); // not in the budget

  const dto = await service.getCurrent(USER);
  assert.equal(dto!.totalSpent, 350);
  assert.equal(dto!.balance, 150);
});

async function seedCredit(amount: number) {
  await Transaction.create({
    userId: USER,
    transactionDate: new Date(CUR_YEAR, CUR_MONTH - 1, 15, 12, 0, 0),
    merchant: 'Salary',
    amount,
    currency: 'USD',
    category: 'income',
    transactionType: 'credit',
    emailId: `c-${Math.random()}`,
  });
}

for (const [label, income, balance, basis] of [
  ['above', 3000, 2600, 'income'],
  ['below', 200, 600, 'budget'],
  ['equal to', 1000, 600, 'budget'],
] as const) {
  test(`balance with income ${label} the budget`, async () => {
    await seedBudget(CUR_YEAR, CUR_MONTH, { Food: 1000 });
    await seedCredit(income);
    await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 400);

    const dto = await service.getCurrent(USER);
    assert.equal(dto!.balance, balance);
    assert.equal(dto!.balanceBasis, basis);
  });
}

test('a member with hidden budget values gets neither balance nor its basis', async () => {
  await seedBudget(CUR_YEAR, CUR_MONTH, { Food: 1000 });
  await seedCredit(3000);

  const masked = maskBudgetForMember((await service.getCurrent(USER))!);
  assert.equal(masked.balance, null);
  assert.equal(masked.balanceBasis, null);
});

const chatContext = (currency: string) => ({ wallet: { userId: TENANT_USER, currency, timezone: 'UTC' }, canSeeBudget: true, userText: '' });

test('the chat budget tool returns the same figures as the budget endpoint', async () => {
  await seedBudget(PREV_YEAR, PREV_MONTH, { Food: 1000 });
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 400);
  await Tenant.create({ primaryUserId: TENANT_USER, type: 'individual', currency: 'EUR' });
  await Budget.updateMany({ userId: USER }, { $set: { userId: TENANT_USER } });
  await Transaction.updateMany({ userId: USER }, { $set: { userId: TENANT_USER, currency: 'EUR' } });

  const dto = (await service.getCurrent(TENANT_USER))!;
  assert.deepEqual(await TOOL_EXECUTORS.get_budget(chatContext('EUR'), {}), {
    monthlyLimit: dto.totalBudget,
    spentThisMonth: dto.totalSpent,
    cardCosts: undefined,
    remaining: 600,
    balanceBasis: 'budget',
  });
});

test('the chat budget tool reports no limit, not zero, without a budget', async () => {
  await seedDebit(CUR_YEAR, CUR_MONTH, 'Food', 40);
  await Transaction.updateMany({ userId: USER }, { $set: { userId: TENANT_USER, currency: 'EUR' } });
  const out = (await TOOL_EXECUTORS.get_budget(chatContext('EUR'), {})) as Record<string, unknown>;
  assert.equal(out.monthlyLimit, null);
  assert.equal(out.remaining, undefined);
  assert.equal(out.spentThisMonth, 40);
});
