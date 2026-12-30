/**
 * With 20,000 transactions in a tenant, the lists and the summary read only that
 * tenant's rows, through an index (openspec financial-insights, "Fast on real
 * volumes"). The database's own profiler reports what every query did, so a new query
 * is covered without a change here.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/query-plans.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Budget, CreditCard, Email, Tenant, Transaction } from '../../../temporal-workflows/src/models';

const ROWS = 20_000;
const DAY_MS = 86_400_000;
const LARGE = String(new mongoose.Types.ObjectId());
const SMALL = String(new mongoose.Types.ObjectId());
const SMALL_ROWS = 40;

let api: TestApi;
let cardId: string;

before(async () => {
  api = await startTestApi();
  await Promise.all([Transaction.init(), Email.init()]);
  await Tenant.create([{ primaryUserId: LARGE }, { primaryUserId: SMALL }]);
  const card = await new CreditCard({
    userId: LARGE, name: 'Visa', network: 'visa', lastFour: '4242', creditLimit: 100_000, annualInterestRate: 60,
    statementDay: 10, paymentDueDay: 3, minimumPaymentShare: 0.1,
    statement: { closingDate: new Date(Date.now() - 40 * DAY_MS).toISOString().slice(0, 8) + '10', principal: 8_000, interestAndFees: 0, overduePrincipal: 0 },
  }).save();
  cardId = String(card._id);
  await Budget.create({ userId: LARGE, year: 2026, month: 1, totalBudget: 100, categories: [] });

  const rows = (userId: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      userId,
      emailId: `m-${i}`,
      merchant: `Shop ${i % 97}`,
      category: ['food', 'health', 'travel', 'housing'][i % 4],
      currency: 'USD',
      amount: (i % 500) + 1,
      transactionType: i % 20 ? 'debit' : 'credit',
      isFixedExpense: i % 50 === 1,
      needsReview: i % 2_000 === 0 ? true : undefined,
      creditCardId: i % 10 === 1 && userId === LARGE ? cardId : undefined,
      transactionDate: new Date(Date.now() - (i % 730) * DAY_MS),
    }));
  await Transaction.collection.insertMany([...rows(LARGE, ROWS), ...rows(SMALL, SMALL_ROWS)] as any[]);
  const emails = (userId: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ userId, emailId: `m-${i}`, threadId: 't', from: 'a@b.c', subject: 'purchase', body: 'text', date: new Date(), fetchedBy: 'test' }));
  await Email.collection.insertMany([...emails(LARGE, 2_000), ...emails(SMALL, SMALL_ROWS)] as any[]);
});
after(() => api.stop());

interface Profiled {
  ns: string;
  op: string;
  planSummary?: string;
  docsExamined?: number;
  hasSortStage?: boolean;
  millis: number;
}

/** What the database did to answer a request. */
async function profile(user: string, path: string): Promise<Profiled[]> {
  const db = mongoose.connection.db!;
  await db.command({ profile: 0 });
  await db.collection('system.profile').drop().catch(() => undefined);
  await db.command({ profile: 2 });
  const { status, body } = await api.call('GET', path, undefined, { user });
  await db.command({ profile: 0 });
  assert.equal(status, 200, JSON.stringify(body));
  const rows = await db
    .collection('system.profile')
    .find({ ns: { $not: /system|\$cmd/ }, planSummary: { $exists: true } })
    .toArray();
  return rows as unknown as Profiled[];
}

const PATHS = [
  '/insights/summary',
  '/insights/summary?startDate=2026-01-01&endDate=2026-12-31',
  '/insights/monthly-expenses',
  '/insights/monthly-expenses?month=2026-01',
  '/transactions',
  '/transactions?category=food&limit=200',
  '/transactions?category=food,health&sort=amount',
  '/transactions?type=expense&minAmount=400&sort=-amount',
  '/transactions?needsReview=true',
  '/transactions?creditCardId=CARD',
  '/transactions?type=expense&paidWith=card&startDate=2026-01-01&endDate=2026-01-31',
  '/transactions?paidWith=other&sort=-amount',
  '/transactions?search=shop%201&startDate=2026-01-01',
  '/transactions/balance',
  '/transactions/spending-pace',
  '/transactions/fixed-expenses',
  '/budgets/current',
  '/credit-cards',
  '/credit-cards/projection',
  '/alerts',
  '/analyses',
  '/emails',
  '/emails?isProcessed=false',
  '/emails/search?q=purchase',
];

for (const path of PATHS) {
  test(`GET ${path}`, async () => {
    const real = path.replace('CARD', cardId);
    // The tenants are few on purpose; reading them all is a scan the database may choose.
    const plans = (await profile(LARGE, real)).filter((p) => !/\.tenants$/.test(p.ns));
    assert.ok(plans.length > 0, 'the profiler saw no query');
    for (const plan of plans) assert.doesNotMatch(plan.planSummary!, /COLLSCAN/, `${plan.ns} ${plan.op}`);

    // A small tenant's request must not touch the large one's rows.
    for (const plan of await profile(SMALL, real)) {
      assert.ok((plan.docsExamined ?? 0) <= SMALL_ROWS, `${plan.ns} read ${plan.docsExamined} rows`);
    }
    if (process.env.SHOW_PLANS) {
      for (const p of plans) console.log(`${path} | ${p.ns.split('.')[1]} ${p.planSummary} docs=${p.docsExamined} sort=${!!p.hasSortStage} ${p.millis}ms`);
    }
  });
}
