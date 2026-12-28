/**
 * GET /api/insights/summary and the transaction filters, through the API. The
 * requirements: openspec financial-insights and transactions-api.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/insights.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  Alert,
  Budget,
  CreditCard,
  Tenant,
  TenantMembership,
  Transaction,
  User,
} from '../../../temporal-workflows/src/models';

let api: TestApi;
let owner: string;
let wallet: string;

before(async () => {
  api = await startTestApi();
});
after(() => api.stop());

async function newUser(tenant: object = {}) {
  const id = String(new mongoose.Types.ObjectId());
  const { _id } = await Tenant.create({ primaryUserId: id, currency: 'DOP', timezone: 'America/Santo_Domingo', ...tenant });
  const identities = [{ provider: 'firebase', subject: id }];
  await User.create({ _id: id, authUid: id, identities, email: `${id}@example.com`, tenantId: _id });
  return { id, wallet: String(_id) };
}

beforeEach(async () => {
  ({ id: owner, wallet } = await newUser({ showBudgetToMembers: false }));
  // Noon of December 27 in Santo Domingo.
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-27T16:00:00Z') });
});
afterEach(() => mock.timers.reset());

const seed = (day: string, amount: number, more: object = {}) =>
  Transaction.create({
    userId: owner,
    emailId: String(new mongoose.Types.ObjectId()),
    merchant: 'Shop',
    category: 'food',
    currency: 'DOP',
    transactionType: 'debit',
    transactionDate: new Date(`${day}T12:00:00-04:00`),
    amount,
    ...more,
  });

async function get(path: string, options: object = {}) {
  const res = await api.call('GET', path, undefined, { user: owner, ...options });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}
const summary = (query = '', options = {}) => get(`/insights/summary${query}`, options);

test('a month without data: amounts are 0, ratios null, lists empty', async () => {
  const body = await summary();
  assert.deepEqual(body.period, {
    startDate: '2026-12-01',
    endDate: '2026-12-27',
    timezone: 'America/Santo_Domingo',
    isCurrentMonth: true,
  });
  assert.deepEqual(body.cashFlow, { income: 0, expenses: 0, net: 0, savingsRate: null, fixed: 0, variable: 0, count: 0 });
  assert.equal(body.comparison.expensesChangePct, null);
  assert.equal(body.cards.usePct, null);
  for (const list of ['otherCurrencies', 'categories', 'topMerchants', 'upcoming', 'recent']) assert.deepEqual(body[list], [], list);
  assert.deepEqual(body.recurring, { monthlyTotal: 0, items: [] });
  assert.equal(body.budget, null);
  assert.deepEqual(body.forecast, {
    projectedExpenses: 0,
    safeToSpendPerDay: null,
    reservedForFixed: 0,
    daysLeft: 5,
    status: 'none',
  });
  assert.equal(body.daily.length, 27);
});

test('income, expenses and balance are the same in the summary, the budget and the balance', async () => {
  await Budget.create({ userId: owner, year: 2026, month: 12, totalBudget: 30_000, categories: [] });
  await seed('2026-12-01', 40_000, { transactionType: 'credit', category: 'income' });
  await seed('2026-12-03', 12_000.1, { isFixedExpense: true, category: 'housing' });
  await seed('2026-12-10', 7_999.95);
  await seed('2026-12-15', 5_000, { cardRole: 'payment' });
  await seed('2026-12-20', 100, { currency: 'USD' });
  await seed('2026-12-31', 0.2);

  const body = await summary();
  const { budget } = await get('/budgets/current');
  const balance = await get('/transactions/balance?startDate=2026-12-01&endDate=2026-12-31');
  const pace = await get('/transactions/spending-pace');

  assert.equal(body.cashFlow.income, 40_000);
  assert.equal(body.cashFlow.expenses, 20_000.25);
  assert.deepEqual([balance.credits, balance.debits], [body.cashFlow.income, body.cashFlow.expenses]);
  assert.equal(balance.balance, body.cashFlow.net);
  assert.equal(budget.totalSpent, body.cashFlow.expenses);
  assert.equal(body.budget.balance, budget.balance);
  assert.deepEqual(body.budget, { total: 30_000, spent: 20_000.25, percentUsed: 66.7, balance: 19_999.75, balanceBasis: 'income' });
  assert.equal(body.forecast.projectedExpenses, pace.projectedExpenses);
  assert.equal(body.forecast.safeToSpendPerDay, pace.safeToSpendPerDay);
  assert.equal(body.forecast.safeToSpendPerDay, 3_999.95);
  assert.deepEqual(body.otherCurrencies, [{ currency: 'USD', income: 0, expenses: 100, count: 1 }]);
  assert.equal(body.cashFlow.savingsRate, 50);
});

test('a month to date is compared with the same days of the month before', async () => {
  await seed('2026-12-02', 1_200);
  await seed('2026-11-27', 1_000);
  await seed('2026-11-28', 9_000);

  const body = await summary();
  assert.deepEqual(body.comparison, {
    startDate: '2026-11-01',
    endDate: '2026-11-27',
    income: 0,
    expenses: 1_000,
    expensesChangePct: 20,
  });
  assert.deepEqual(body.categories, [
    { category: 'food', spent: 1_200, sharePct: 100, previous: 1_000, changePct: 20, isUnusual: false },
  ]);

  const past = await summary('?startDate=2026-11-01&endDate=2026-11-30');
  assert.equal(past.period.isCurrentMonth, false);
  assert.equal(past.cashFlow.expenses, 10_000);
  assert.equal(past.budget, null);
  assert.equal(past.forecast, null);
});

test('a category far above its usual spending by this day is marked', async () => {
  for (const month of ['09', '10', '11']) {
    await seed(`2026-${month}-15`, 10_000, { category: 'groceries' });
    await seed(`2026-${month}-29`, 40_000, { category: 'groceries' });
    await seed(`2026-${month}-10`, 100, { category: 'education' });
  }
  await seed('2026-12-15', 13_000, { category: 'groceries' });
  await seed('2026-12-15', 300, { category: 'education' });
  await seed('2026-12-15', 36_700, { category: 'housing', isFixedExpense: true });

  const { categories } = await summary();
  const marked = categories.filter((c: any) => c.isUnusual).map((c: any) => c.category);
  // Housing has no past spending at all, so all of it is unusual; education is noise.
  assert.deepEqual(marked, ['housing', 'groceries']);
});

test('a fixed expense the bank renamed is neither expected again nor everyday spending', async () => {
  await seed('2026-11-05', 69_836.92, { merchant: 'Banreservas', category: 'housing', isFixedExpense: true });
  await seed('2026-12-01', 69_836.92, { merchant: 'Loan Payment', category: 'housing' });
  await seed('2026-12-20', 2_700);
  const { forecast, upcoming, cashFlow } = await summary();
  assert.equal(forecast.reservedForFixed, 0);
  assert.equal(forecast.projectedExpenses, 72_885.31); // 69,836.92 + 2,700 + 4 days at 27÷31 of 100
  assert.deepEqual(upcoming, []);
  assert.equal(cashFlow.expenses, 72_536.92);
});

test('what is coming: monthly charges, unposted fixed expenses and a card due soon', async () => {
  for (const month of ['10', '11', '12']) await seed(`2026-${month}-05`, 15, { merchant: 'Netflix' });
  const fixed = { isFixedExpense: true, category: 'housing' };
  await seed('2026-11-30', 9_000, { merchant: 'Rent', ...fixed });
  await seed('2026-11-10', 700, { merchant: 'Gym', ...fixed });
  await seed('2026-11-02', 50, { merchant: 'Water', ...fixed });
  await seed('2026-12-02', 50, { merchant: 'Water', ...fixed });
  const card = await new CreditCard({
    userId: owner, name: 'Visa', network: 'visa', lastFour: '4242', creditLimit: 100_000, annualInterestRate: 60,
    statementDay: 10, paymentDueDay: 3, minimumPaymentShare: 0.1,
    statement: { closingDate: '2026-12-10', principal: 8_000, interestAndFees: 0, overduePrincipal: 0 },
  }).save();
  const before = await summary();

  assert.deepEqual(before.recurring, {
    monthlyTotal: 15,
    items: [{ merchant: 'Netflix', amount: 15, nextExpectedDate: '2027-01-05' }],
  });
  assert.deepEqual(before.upcoming, [
    { kind: 'fixed', label: 'Rent', amount: 9_000, dueDate: '2026-12-30', cardId: null },
    { kind: 'card', label: 'Visa', amount: 8_000, dueDate: '2027-01-03', cardId: String(card._id) },
    { kind: 'fixed', label: 'Gym', amount: 700, dueDate: null, cardId: null },
  ]);
  assert.equal(before.cashFlow.expenses, 65, 'the card payment is not an expense');
  assert.deepEqual(before.cards, { owed: 8_000, limit: 100_000, usePct: 8, dueThisMonth: 0, monthCosts: 0 });
});

test('a member of a wallet with a hidden budget sees spending and nothing about the budget', async () => {
  await Budget.create({ userId: owner, year: 2026, month: 12, totalBudget: 30_000, categories: [] });
  await seed('2026-12-10', 7_500);
  const member = await newUser();
  await TenantMembership.create({ tenantId: wallet, userId: member.id, invitedBy: owner });

  const body = await summary('', { user: member.id, wallet });
  assert.equal(body.cashFlow.expenses, 7_500);
  assert.equal(body.forecast, null);
  assert.deepEqual(body.budget, { total: null, spent: 7_500, percentUsed: null, balance: null, balanceBasis: null, budgetHidden: true });
  assert.doesNotMatch(JSON.stringify(body), /30000|22500/);
});

test('counts what waits for the user, and lists the latest four as the list does', async () => {
  for (let day = 1; day <= 6; day++) await seed(`2026-12-0${day}`, day, { needsReview: day === 1 });
  await Alert.create([{ userId: owner, read: false }, { userId: owner, read: true }]);
  const body = await summary();
  assert.equal(body.unreadAlerts, 1);
  assert.equal(body.needsReview, 1);
  const { transactions } = await get('/transactions?limit=4');
  assert.deepEqual(body.recent, transactions);
});

test('a period is refused when it is too long or ends before it starts', async () => {
  for (const query of ['?startDate=2024-01-01&endDate=2026-01-01', '?startDate=0001-01-01', '?startDate=2026-02-01&endDate=2026-01-01', '?startDate=x']) {
    assert.equal((await api.call('GET', `/insights/summary${query}`, undefined, { user: owner })).status, 400, query);
  }
});

// ---------------------------------------------------------------------------
// GET /transactions
// ---------------------------------------------------------------------------

test('large purchases on a card, largest first, without repeating or skipping a row', async () => {
  const creditCardId = String(new mongoose.Types.ObjectId());
  for (let i = 0; i < 7; i++) await seed('2026-12-05', 2_000 + (i % 3) * 100, { creditCardId });
  await seed('2026-12-05', 1_999.99, { creditCardId });
  await seed('2026-12-05', 5_000);
  await seed('2026-12-05', 9_000, { creditCardId, cardRole: 'payment' });

  const ids: string[] = [];
  const amounts: number[] = [];
  for (let offset = 0; offset < 7; offset += 2) {
    const page = await get(`/transactions?type=expense&minAmount=2000&creditCardId=${creditCardId}&sort=-amount&limit=2&offset=${offset}`);
    assert.equal(page.pagination.total, 7);
    for (const tx of page.transactions) {
      ids.push(tx.id);
      amounts.push(-tx.amount);
    }
  }
  assert.equal(new Set(ids).size, 7);
  assert.deepEqual(amounts, [2_200, 2_200, 2_100, 2_100, 2_000, 2_000, 2_000].sort((a, b) => b - a));
});

test('totals cover every match, per currency, whatever the page', async () => {
  await Promise.all(Array.from({ length: 118 }, () => seed('2026-12-05', 10.1)));
  await seed('2026-12-06', 500, { transactionType: 'credit' });
  await seed('2026-12-06', 20, { currency: 'USD' });
  for (const offset of [0, 50, 100]) {
    const { totals, pagination } = await get(`/transactions?limit=50&offset=${offset}`);
    assert.equal(pagination.total, 120);
    assert.deepEqual(totals, [
      { currency: 'DOP', income: 500, expenses: 1_191.8, net: -691.8, count: 119 },
      { currency: 'USD', income: 0, expenses: 20, net: -20, count: 1 },
    ]);
  }
});

test('filters combine: several categories, source, currency, dates and review', async () => {
  await seed('2026-12-05', 1, { category: 'health', source: 'manual', needsReview: true });
  await seed('2026-12-05', 2, { category: 'food', source: 'manual' });
  await seed('2026-12-05', 3, { category: 'travel', source: 'manual' });
  await seed('2026-12-05', 4, { category: 'food', source: 'manual', currency: 'USD' });
  await seed('2026-11-05', 5, { category: 'food', source: 'manual' });
  const amounts = async (query: string) =>
    (await get(`/transactions?${query}`)).transactions.map((t: any) => -t.amount).sort();
  const base = 'source=manual&currency=dop&startDate=2026-12-01';
  assert.deepEqual(await amounts(`${base}&category=food,health`), [1, 2]);
  assert.deepEqual(await amounts(`${base}&category=food&category=health`), [1, 2]);
  assert.deepEqual(await amounts(`${base}&category=all`), [1, 2, 3]);
  assert.deepEqual(await amounts('needsReview=true'), [1]);
  assert.deepEqual(await amounts('needsReview=false'), [2, 3, 4, 5]);
  assert.deepEqual(await amounts('maxAmount=2&sort=amount'), [1, 2]);
});

test('an impossible range or an unknown sort is refused', async () => {
  for (const query of ['minAmount=10&maxAmount=5', 'sort=merchant', 'type=all', 'minAmount=abc', 'creditCardId=1']) {
    assert.equal((await api.call('GET', `/transactions?${query}`, undefined, { user: owner })).status, 400, query);
  }
});

test('confirming a doubtful transaction clears the mark and nothing else', async () => {
  const { _id } = await seed('2026-12-05', 10, { needsReview: true, note: 'n', isRecurrent: true });
  const path = `/transactions/${String(_id)}`;
  const { transaction: marked } = await get(path);
  assert.equal(marked.needsReview, true);
  const { status } = await api.call('PATCH', path, { needsReview: false }, { user: owner });
  assert.equal(status, 200);
  assert.deepEqual((await get(path)).transaction, { ...marked, needsReview: false });

  await Transaction.updateOne({ _id }, { needsReview: true });
  await api.call('PATCH', path, { note: 'edited' }, { user: owner });
  assert.equal((await get(path)).transaction.needsReview, false);
  assert.equal((await api.call('PATCH', path, { needsReview: true }, { user: owner })).status, 400);
});
