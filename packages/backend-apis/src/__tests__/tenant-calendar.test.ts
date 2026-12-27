/**
 * A tenant's timezone and currency, through the API. The requirements: openspec
 * tenancy, "Tenant timezone" and "Days and months follow the tenant"; financial
 * insights, "Currencies are never mixed".
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/tenant-calendar.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Alert, Budget, Tenant, User } from '../../../temporal-workflows/src/models';

let api: TestApi;
let user: string;

before(async () => {
  api = await startTestApi();
});
after(() => api.stop());
beforeEach(async () => {
  user = String(new mongoose.Types.ObjectId());
  const tenant = await Tenant.create({ primaryUserId: user, currency: 'DOP' });
  const identities = [{ provider: 'firebase', subject: user }];
  await User.create({ _id: user, authUid: user, identities, email: `${user}@example.com`, tenantId: tenant._id });
});

const setTimezone = (timezone: string) => api.call('PATCH', '/tenants/me', { timezone }, { user });
const spend = (amount: number, transactionDate: string, more: object = {}) =>
  api.call('POST', '/transactions', { merchant: 'Shop', category: 'food', amount, transactionDate, ...more }, { user });
const debits = async (startDate: string, endDate: string) =>
  (await api.call('GET', `/transactions/balance?startDate=${startDate}&endDate=${endDate}`, undefined, { user })).body.debits;

test('the default timezone is reported as one until the owner sets another', async () => {
  const { body } = await api.call('GET', '/tenants/me', undefined, { user });
  assert.equal(body.tenant.timezone, 'UTC');
  assert.equal(body.tenant.timezoneIsDefault, true);

  const { status, body: changed } = await setTimezone('America/Santo_Domingo');
  assert.equal(status, 200);
  assert.equal(changed.tenant.timezone, 'America/Santo_Domingo');
  assert.equal(changed.tenant.timezoneIsDefault, false);
});

test('a name that is not a timezone is refused and changes nothing', async () => {
  const { status, body } = await setTimezone('Santo Domingo');
  assert.equal(status, 400);
  assert.match(body.message, /timezone/);
  assert.equal((await Tenant.findOne({ primaryUserId: user }).lean())!.timezone, undefined);
});

test('a purchase on November 30 at 21:00 local time counts in November everywhere', async () => {
  await setTimezone('America/Santo_Domingo');
  await Budget.create({ userId: user, year: 2026, month: 11, totalBudget: 1000, categories: [] });
  await spend(50, '2026-11-30T21:00:00-04:00');

  assert.equal(await debits('2026-11-01', '2026-11-30'), 50);
  assert.equal(await debits('2026-12-01', '2026-12-31'), 0);
  const listed = await api.call('GET', '/transactions?startDate=2026-11-30&endDate=2026-11-30', undefined, { user });
  assert.equal(listed.body.pagination.total, 1);
  const budget = await api.call('POST', '/budgets', { year: 2026, month: 11, limitAmount: 1000 }, { user });
  assert.equal(budget.body.budget.totalSpent, 50);

  // 23:00 on November 30 in Santo Domingo is already December in UTC.
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T03:00:00Z') });
  try {
    const current = await api.call('GET', '/budgets/current', undefined, { user });
    assert.equal(current.body.budget.month, 11);
    assert.equal(current.body.budget.totalSpent, 50);
  } finally {
    mock.timers.reset();
  }
});

test('that purchase raises the alert of November and closes with the card statement of November 30', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-02T15:00:00Z') });
  try {
    await setTimezone('America/Santo_Domingo');
    await Budget.create({ userId: user, year: 2026, month: 11, totalBudget: 40, categories: [{ category: 'food', budgetAmount: 40 }] });
    const card = {
      name: 'Visa', network: 'visa', lastFour: '4242', creditLimit: 1000, annualInterestRate: 60, statementDay: 30,
      paymentDueDay: 20, statement: { closingDate: '2026-10-30', principal: 0, interestAndFees: 0 },
    };
    const created = await api.call('POST', '/credit-cards', card, { user });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    await spend(50, '2026-11-30T21:00:00-04:00', { creditCardId: created.body.creditCard.id });

    const alerts = await Alert.find({ userId: user }).lean();
    assert.deepEqual(alerts.map(({ dedupeKey }) => dedupeKey), ['over:budget:food:2026-11']);
    const { body } = await api.call('GET', `/credit-cards/${created.body.creditCard.id}`, undefined, { user });
    const { statement } = body.creditCard.status;
    assert.equal(statement.closingDate, '2026-11-30');
    assert.equal(statement.principal, 50);
  } finally {
    mock.timers.reset();
  }
});

test('every purchase of a March with a clock change is counted once', async () => {
  await setTimezone('America/New_York');
  const times = ['2026-03-01T00:00', '2026-03-08T01:59', '2026-03-08T03:00', '2026-03-31T23:59'];
  // Without an offset the time is the tenant's.
  for (const time of times) await spend(1, time);
  await spend(100, '2026-02-28T23:59');
  await spend(100, '2026-04-01T00:00');

  assert.equal(await debits('2026-03-01', '2026-03-31'), 4);
});

test('a new transaction takes the tenant’s currency, and others are never added to it', async () => {
  const { body } = await spend(5000, '2026-06-10T12:00:00Z');
  assert.equal(body.transaction.currency, 'DOP');
  await spend(100, '2026-06-11T12:00:00Z', { currency: 'usd' });
  await Budget.create({ userId: user, year: 2026, month: 6, totalBudget: 9000, categories: [{ category: 'food', budgetAmount: 9000 }] });

  const balance = await api.call('GET', '/transactions/balance?startDate=2026-06-01&endDate=2026-06-30', undefined, { user });
  assert.equal(balance.body.currency, 'DOP');
  assert.equal(balance.body.debits, 5000);
  assert.deepEqual(balance.body.otherCurrencies, [{ currency: 'USD', income: 0, expenses: 100, count: 1 }]);

  const budget = await api.call('POST', '/budgets', { year: 2026, month: 6, limitAmount: 9000 }, { user });
  assert.equal(budget.body.budget.totalSpent, 5000);
});

test('periodStart names its month in any timezone', async () => {
  await setTimezone('America/Santo_Domingo');
  for (const periodStart of ['2026-06-01', '2026-06-01T00:00:00.000Z', '2026-06-30T23:00:00-04:00']) {
    const { body } = await api.call('POST', '/budgets', { periodStart, limitAmount: 10 }, { user });
    assert.equal(body.budget.month, 6, periodStart);
    assert.equal(body.budget.periodEnd, '2026-06-30');
  }
});

test('a timezone the database cannot group by is refused, so the figures keep working', async () => {
  for (const timezone of ['utc', 'america/santo_domingo', 'America/santo_domingo']) {
    assert.equal((await setTimezone(timezone)).status, 400, timezone);
  }
  assert.equal((await api.call('GET', '/insights/summary', undefined, { user })).status, 200);
});

test('a currency stored in lower case counts the same amounts', async () => {
  await Tenant.updateOne({ primaryUserId: user }, { $set: { currency: 'dop' } });
  await spend(100, '2026-11-15', { currency: 'DOP' });
  assert.equal(await debits('2026-11-01', '2026-11-30'), 100);
});

test('a date that does not exist is refused, and an amount keeps two decimals', async () => {
  for (const date of ['5', '2026-02-30', 'June 5, 2026']) assert.equal((await spend(10, date)).status, 400, date);
  const { status, body } = await spend(10.129, '2026-06-05');
  assert.equal(status, 201);
  assert.equal(body.transaction.amount, -10.13);
});
