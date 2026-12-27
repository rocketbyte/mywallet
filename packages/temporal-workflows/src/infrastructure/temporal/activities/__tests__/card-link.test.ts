/**
 * Tests for credit cards in the workflows: ingested transactions link to a card
 * by their last digits, recurring copies keep the link, and card payments stay
 * out of the analysis totals and budget alerts.
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/infrastructure/temporal/activities/__tests__/card-link.test.ts
 */
import 'reflect-metadata';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { container as rootContainer } from 'tsyringe';
import { Context } from '@temporalio/activity';

import { createAnalysisActivities } from '../analysis.activities';
import { createMonthlyAnalysisActivities } from '../monthly-analysis.activities';
import { createPipelineActivities } from '../pipeline.activities';
import { createRecurringActivities } from '../recurring.activities';
import { createDailyAnalysisTools } from '../../../analysis/tools/daily.tools';
import { createMonthlyAnalysisTools } from '../../../analysis/tools/monthly.tools';
import { Alert } from '../../../../models/alert.model';
import { Budget } from '../../../../models/budget.model';
import { CreditCard } from '../../../../models/credit-card.model';
import { Transaction } from '../../../../models/transaction.model';
import { evaluateBudgetAlert } from '../../../../shared/budget-alert';
import type { RawTransactionData } from '../../../../shared/types';

(Context as any).current = () => ({ heartbeat: () => {} });

const USER = String(new mongoose.Types.ObjectId());
const NOON = new Date('2026-06-10T12:00:00.000Z');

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
  await Promise.all([
    Alert.deleteMany({}),
    Budget.deleteMany({}),
    CreditCard.deleteMany({}),
    Transaction.deleteMany({}),
  ]);
});

/** The real repository's decorators do not load here, so `save` writes to the same model. */
function buildContainer() {
  const c = rootContainer.createChildContainer();
  c.register('AIGatewayInterface', { useValue: {} });
  c.register('FinancialAnalyzerRegistry', { useValue: {} });
  c.register('PipelineStepRepositoryInterface', {
    useValue: { getActiveStep: async () => ({ version: 1 }) },
  });
  c.register('TransactionRepositoryInterface', {
    useValue: {
      findByEmailId: async () => null,
      findRecentDuplicate: async () => null,
      save: async ({ id: _id, ...fields }: any) => {
        const doc = await Transaction.create(fields);
        return { ...doc.toObject(), id: String(doc._id) };
      },
    },
  });
  c.register('EmailRepositoryInterface', {
    useValue: { findById: async () => null, updateProcessingStatus: async () => {} },
  });
  return c;
}

async function seedCard(lastFour = '4242', userId = USER): Promise<string> {
  const card = await CreditCard.create({
    userId,
    name: 'Card',
    network: 'visa',
    lastFour,
    creditLimit: 1_000,
    annualInterestRate: 60,
    statementDay: 10,
    paymentDueDay: 5,
    minimumPaymentShare: 1 / 12,
    statement: { closingDate: '2026-05-10', principal: 0, interestAndFees: 0 },
    loans: [],
  });
  return String(card._id);
}

async function ingest(raw: Partial<RawTransactionData> = {}) {
  const { storeTransaction } = createPipelineActivities(buildContainer());
  const { transactionId } = await storeTransaction({
    userId: USER,
    emailId: randomUUID(),
    workflowId: 'wf',
    workflowRunId: 'run',
    rawData: {
      merchant: 'Shop',
      amount: 10,
      currency: 'USD',
      transactionDate: NOON,
      transactionType: 'debit',
      bankName: 'Bank',
      accountLast4: '4242',
      category: 'shopping',
      confidence: 0.9,
      ...raw,
    },
  });
  return (await Transaction.findById(transactionId).lean())!;
}

async function seedTx(over: object) {
  return Transaction.create({
    userId: USER,
    emailId: randomUUID(),
    transactionDate: NOON,
    merchant: 'Shop',
    amount: 100,
    category: 'shopping',
    transactionType: 'debit',
    ...over,
  });
}

test('a purchase alert links to the card with the same last digits', async () => {
  const cardId = await seedCard();
  await seedCard('1111');
  await seedCard('4242', 'someone-else');
  for (const accountLast4 of ['4242', '****4242', 'XXXX-XXXX-XXXX-4242']) {
    await Transaction.deleteMany({});
    const tx = await ingest({ accountLast4 });
    assert.deepEqual([tx.creditCardId, tx.cardRole], [cardId, 'purchase'], accountLast4);
  }
});

test('a transfer to the card is a payment', async () => {
  const cardId = await seedCard();
  const tx = await ingest({ category: 'transfer' });
  assert.deepEqual([tx.creditCardId, tx.cardRole], [cardId, 'payment']);
});

test('no match, two matches or no digits: stored without a link', async () => {
  await seedCard('4242', 'someone-else');
  assert.equal((await ingest()).creditCardId, undefined, "another tenant's card");

  await seedCard();
  await seedCard();
  assert.equal((await ingest({ amount: 11 })).creditCardId, undefined, 'ambiguous');
  assert.equal((await ingest({ amount: 12, accountLast4: undefined })).creditCardId, undefined);
  assert.equal((await ingest({ amount: 13, accountLast4: '42' })).creditCardId, undefined);
  assert.equal(await Transaction.countDocuments({}), 4);
});

test('a recurring copy keeps the card and its role', async () => {
  const cardId = await seedCard();
  const at = new Date(2026, 4, 15, 12);
  await seedTx({ isRecurrent: true, transactionDate: at, creditCardId: cardId, cardRole: 'payment' });
  await seedTx({ isRecurrent: true, transactionDate: at });

  const result = await createRecurringActivities().copyRecurringTransactionsForUserPage({
    userId: USER,
    sourceStart: new Date(2026, 4, 1),
    sourceEnd: new Date(2026, 5, 1),
    targetYear: 2026,
    targetMonth0: 5,
    targetYearMonth: '2026-06',
    limit: 10,
  });
  assert.equal(result.copied, 2);
  const copies = await Transaction.find({ source: 'recurring' }).sort({ _id: 1 }).lean();
  assert.deepEqual(
    copies.map((c) => [c.creditCardId, c.cardRole]),
    [[cardId, 'payment'], [undefined, undefined]],
  );
});

test('card payments stay out of every analysis figure', async () => {
  await Budget.create({ userId: USER, year: 2026, month: 6, totalBudget: 500, categories: [] });
  await seedTx({});
  await seedTx({ cardRole: 'payment', merchant: 'Card payment' });
  await seedTx({ cardRole: 'payment', transactionType: 'credit', amount: 40 });

  const container = buildContainer();
  const daily = await createAnalysisActivities(container).aggregateDailyContext({
    userId: USER,
    analysisDate: '2026-06-10',
  });
  assert.deepEqual(daily.totals, { income: 0, expenses: 100, net: -100 });
  assert.equal(daily.balance, -100);
  assert.equal(daily.transactions.length, 1);
  assert.equal(daily.budgetSnapshot?.totalSpent, 100);

  const monthly = await createMonthlyAnalysisActivities(container).aggregateMonthlyContext({
    userId: USER,
    year: 2026,
    month: 6,
  });
  assert.deepEqual(monthly.totals, { income: 0, expenses: 100, net: -100 });
  assert.equal(monthly.balance, -100);

  const tools = [...createDailyAnalysisTools(), ...createMonthlyAnalysisTools()];
  const run = (name: string, args: object) =>
    tools.find((t) => t.definition.name === name)!.execute(args as any, { userId: USER }) as Promise<any>;
  const month = { year: 2026, month: 6 };
  assert.equal((await run('getTransactionsForDay', { date: '2026-06-10' })).length, 1);
  assert.equal((await run('getMerchantHistory', { merchant: 'Card payment' })).length, 0);
  assert.deepEqual(await run('getMonthTotals', month), { income: 0, expenses: 100, net: -100 });
  assert.deepEqual(await run('getCategoryTotalsForMonth', month), [
    { category: 'shopping', total: 100, count: 1 },
  ]);
});

test('a card payment never pushes a category over its budget', async () => {
  await Budget.create({
    userId: USER,
    year: 2026,
    month: 6,
    totalBudget: 150,
    categories: [{ category: 'shopping', budgetAmount: 150 }],
  });
  await seedTx({});
  await seedTx({ cardRole: 'payment' });
  const candidate = {
    userId: USER,
    category: 'shopping',
    transactionType: 'debit' as const,
    transactionDate: NOON,
  };
  await evaluateBudgetAlert(candidate);
  assert.equal(await Alert.countDocuments({}), 0);

  await seedTx({ amount: 50 });
  await evaluateBudgetAlert(candidate);
  assert.equal(await Alert.countDocuments({}), 1, 'purchases still do');
});
