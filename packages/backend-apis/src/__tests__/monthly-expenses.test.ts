/**
 * GET /api/insights/monthly-expenses, GET /api/credit-cards/projection and the `paidWith`
 * filter, through the API. The requirements: openspec add-monthly-expenses-view.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/__tests__/monthly-expenses.test.ts
 */
import { startTestApi, type TestApi } from './support/test-api';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { CreditCard, Tenant, Transaction } from '../../../temporal-workflows/src/models';

let api: TestApi;
let owner: string;

before(async () => {
  api = await startTestApi();
});
after(() => api.stop());

async function newUser() {
  const id = String(new mongoose.Types.ObjectId());
  await Tenant.create({ primaryUserId: id, currency: 'DOP', timezone: 'America/Santo_Domingo' });
  return id;
}

/** Noon in Santo Domingo. */
const clock = (day: string) => mock.timers.setTime(Date.parse(`${day}T16:00:00Z`));

beforeEach(async () => {
  owner = await newUser();
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T16:00:00Z') });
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

const newCard = async (over: object = {}): Promise<string> => {
  const card = await new CreditCard({
    userId: owner, name: 'Visa Gold', network: 'visa', lastFour: '4242', creditLimit: 50_000, annualInterestRate: 60,
    statementDay: 20, paymentDueDay: 12, minimumPaymentShare: 1 / 12,
    statement: { closingDate: '2026-12-20', principal: 18_000, interestAndFees: 420, overduePrincipal: 0 },
    ...over,
  }).save();
  return String(card._id);
};
/** Owes 3,100, due on December 30, and closes on the 31st. */
const mastercard = () =>
  newCard({
    name: 'Mastercard Blue', lastFour: '5555', statementDay: 31, paymentDueDay: 30,
    statement: { closingDate: '2026-11-30', principal: 3_100, interestAndFees: 0, overduePrincipal: 0 },
  });

/** 65,239.75 without cards in 42 expenses, 31,240.50 on them and a card payment of 15,000. */
async function december() {
  const onCard = { creditCardId: String(new mongoose.Types.ObjectId()), cardRole: 'purchase' };
  await Promise.all([
    ...Array.from({ length: 41 }, (_, i) => seed(`2026-12-${String(1 + (i % 27)).padStart(2, '0')}`, 1_500)),
    seed('2026-12-04', 3_739.75),
    seed('2026-12-09', 31_000, onCard),
    seed('2026-12-20', 240.5, onCard),
    seed('2026-12-12', 15_000, { ...onCard, cardRole: 'payment', category: 'transfer' }),
    seed('2026-12-01', 90_000, { transactionType: 'credit', category: 'income' }),
  ]);
}

async function get(path: string, user = owner) {
  const res = await api.call('GET', path, undefined, { user });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}
const monthly = (month?: string, user?: string) => get(`/insights/monthly-expenses${month ? `?month=${month}` : ''}`, user);

// ---------------------------------------------------------------------------
// A month with and without cards
// ---------------------------------------------------------------------------

test('a wallet without data: zeros, no unknown interest and six months', async () => {
  assert.deepEqual(await monthly(), {
    month: '2026-12',
    currency: 'DOP',
    timezone: 'America/Santo_Domingo',
    isCurrentMonth: true,
    expenses: 0,
    withoutCards: { total: 0, count: 0 },
    onCards: { total: 0, count: 0, bankCharges: 0 },
    cardInterest: { charged: 0, ifUnpaid: 0, isPartial: false, items: [] },
    withInterest: 0,
    cardPayments: { total: 0, count: 0 },
    everyMonth: { total: 0, posted: 0, toCome: 0, items: [] },
    trend: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) => ({ month, withoutCards: 0, onCards: 0, charged: 0 })),
    otherCurrencies: [],
  });
});

test('purchases and a card payment: the parts add up to the expenses of the summary', async () => {
  await december();
  await seed('2026-12-05', 100, { currency: 'USD' });
  const body = await monthly();
  assert.equal(body.expenses, 96_480.25);
  assert.deepEqual(body.withoutCards, { total: 65_239.75, count: 42 });
  assert.deepEqual(body.onCards, { total: 31_240.5, count: 2, bankCharges: 0 });
  assert.deepEqual(body.cardPayments, { total: 15_000, count: 1 });
  assert.deepEqual(body.otherCurrencies, [{ currency: 'USD', income: 0, expenses: 100, count: 1 }]);
  assert.equal((await get('/insights/summary')).cashFlow.expenses, body.expenses);
});

test('amounts with parts of a cent never make the parts differ from the whole', async () => {
  for (const amount of [0.005, 1.004, 2.336]) {
    await seed('2026-12-05', amount);
    await seed('2026-12-05', amount, { cardRole: 'purchase' });
  }
  const { expenses, withoutCards, onCards } = await monthly();
  assert.equal(Math.round((withoutCards.total + onCards.total) * 100), Math.round(expenses * 100));
  assert.equal((await get('/insights/summary')).cashFlow.expenses, expenses);
});

test('purchases on a card deleted later still count as paid with a card', async () => {
  const id = await newCard();
  await seed('2026-11-10', 700, { creditCardId: id, cardRole: 'purchase' });
  await api.call('DELETE', `/credit-cards/${id}`, undefined, { user: owner });
  assert.equal((await monthly('2026-11')).onCards.total, 700);
});

test('nothing of another tenant is in a month or in the projection', async () => {
  await december();
  await newCard();
  const other = await newUser();
  const body = await monthly(undefined, other);
  assert.deepEqual([body.expenses, body.cardInterest.charged, body.cardPayments.total], [0, 0, 0]);
  assert.deepEqual((await get('/credit-cards/projection', other)).cards, []);
});

test('the months and days are those of the tenant’s calendar', async () => {
  await seed('2026-12-01', 5, { transactionDate: new Date('2026-12-01T03:59:59Z') });
  await seed('2026-12-01', 7, { transactionDate: new Date('2026-12-01T04:00:00Z') });
  assert.deepEqual((await monthly()).trend.slice(4).map((m: any) => m.withoutCards), [5, 7]);
});

test('a month to come, or what is not a month, is refused', async () => {
  for (const month of ['2027-01', '2026-13', '2026-1', '2026-12-01', 'x', '']) {
    const { status } = await api.call('GET', `/insights/monthly-expenses?month=${month}`, undefined, { user: owner });
    assert.equal(status, 400, month);
  }
  // Already January in UTC, and still December here.
  mock.timers.setTime(Date.parse('2027-01-01T02:00:00Z'));
  assert.equal((await monthly()).month, '2026-12');
});

test('months side by side: one without expenses is there with zeros, in its place', async () => {
  await december();
  await seed('2026-08-10', 300);
  await seed('2026-10-10', 200, { cardRole: 'purchase' });
  await seed('2026-06-30', 999);
  const { trend } = await monthly();
  assert.deepEqual(trend.map((m: any) => [m.month, m.withoutCards, m.onCards]), [
    ['2026-07', 0, 0], ['2026-08', 300, 0], ['2026-09', 0, 0], ['2026-10', 0, 200], ['2026-11', 0, 0], ['2026-12', 65_239.75, 31_240.5],
  ]);
  const august = await monthly('2026-08');
  assert.deepEqual([august.isCurrentMonth, august.expenses, august.trend[0].month, august.trend[4].withoutCards], [false, 300, '2026-03', 0]);
});

// ---------------------------------------------------------------------------
// Card interest
// ---------------------------------------------------------------------------

test('one card charged and one still avoidable', async () => {
  await december();
  const [visa, blue] = [await newCard(), await mastercard()];
  const { cardInterest, withInterest } = await monthly();
  assert.deepEqual(cardInterest, {
    charged: 420,
    ifUnpaid: 155,
    isPartial: false,
    items: [
      { cardId: visa, name: 'Visa Gold', kind: 'charged', amount: 420, closingDate: '2026-12-20', dueDate: null },
      { cardId: blue, name: 'Mastercard Blue', kind: 'ifUnpaid', amount: 155, closingDate: '2026-12-31', dueDate: '2026-12-30' },
    ],
  });
  assert.equal(withInterest, 97_055.25);
});

test('paid in time, nothing depends on paying; not paid, it becomes certain', async () => {
  const id = await mastercard();
  clock('2026-12-31');
  assert.deepEqual([(await monthly()).cardInterest.charged, (await monthly()).cardInterest.ifUnpaid], [155, 0], 'the due date passed');

  await seed('2026-12-28', 3_100, { creditCardId: id, cardRole: 'payment' });
  clock('2026-12-28');
  assert.deepEqual([(await monthly()).cardInterest.charged, (await monthly()).cardInterest.ifUnpaid], [0, 0]);
});

test('interest the bank announced is an expense on the card and is not added again', async () => {
  await december();
  const id = await newCard();
  await seed('2026-12-20', 420, { merchant: 'Intereses por financiamiento', creditCardId: id, cardRole: 'purchase' });
  const { expenses, onCards, cardInterest, withInterest } = await monthly();
  assert.deepEqual(onCards, { total: 31_660.5, count: 3, bankCharges: 420 });
  assert.deepEqual([cardInterest.charged, cardInterest.items], [0, []]);
  assert.deepEqual([expenses, withInterest], [96_900.25, 96_900.25]);
});

test('the statement of next month is not in this one', async () => {
  await newCard({ statement: { closingDate: '2026-12-20', principal: 18_000, interestAndFees: 0, overduePrincipal: 0 } });
  const { charged, ifUnpaid } = (await monthly()).cardInterest;
  assert.deepEqual([charged, ifUnpaid], [0, 0]);
});

test('before the statement entered, the interest is not known, which is not zero', async () => {
  await newCard();
  await seed('2026-10-05', 80);
  const october = await monthly('2026-10');
  assert.deepEqual(october.cardInterest, { charged: null, ifUnpaid: 0, isPartial: false, items: [] });
  assert.equal(october.withInterest, 80);
  assert.deepEqual((await monthly()).trend.map((m: any) => m.charged), [null, null, null, null, null, 420]);

  // The other card is known since November.
  await mastercard();
  const november = await monthly('2026-11');
  assert.deepEqual([november.cardInterest.charged, november.cardInterest.isPartial], [0, true]);
});

// ---------------------------------------------------------------------------
// What is paid every month
// ---------------------------------------------------------------------------

test('fixed expenses: what was paid and what is still to come', async () => {
  const fixed = { isFixedExpense: true, category: 'bills' };
  await seed('2026-12-03', 39_733, { ...fixed, merchant: 'Rent', category: 'housing' });
  await seed('2026-11-03', 39_733, { ...fixed, merchant: 'Rent', category: 'housing' });
  await seed('2026-11-30', 2_850, { ...fixed, merchant: 'Edesur' });
  assert.deepEqual((await monthly()).everyMonth, {
    total: 42_583,
    posted: 39_733,
    toCome: 2_850,
    items: [
      { merchant: 'Rent', category: 'housing', amount: 39_733, day: 3, isPosted: true },
      { merchant: 'Edesur', category: 'bills', amount: 2_850, day: 30, isPosted: false },
    ],
  });
  const november = (await monthly('2026-11')).everyMonth;
  assert.deepEqual([november.total, november.toCome, november.items.length], [42_583, 0, 2]);
  // In December, nothing of November is still to come.
  clock('2027-01-10');
  assert.deepEqual((await monthly()).everyMonth.toCome, 39_733);
  assert.deepEqual((await monthly('2026-12')).everyMonth.toCome, 0);
});

// ---------------------------------------------------------------------------
// The filter
// ---------------------------------------------------------------------------

test('from each figure to its transactions, with the same count and total', async () => {
  await december();
  const { withoutCards, onCards } = await monthly();
  const listed = async (query: string) => {
    const { totals, pagination } = await get(`/transactions?startDate=2026-12-01&endDate=2026-12-31&${query}`);
    return { total: totals[0]?.expenses ?? 0, count: pagination.total };
  };
  assert.deepEqual(await listed('type=expense&paidWith=other'), withoutCards);
  assert.deepEqual(await listed('type=expense&paidWith=card'), { total: onCards.total, count: onCards.count });
  assert.equal((await listed('type=expense&paidWith=other&minAmount=2000&category=food&search=shop')).count, 1, 'with every other filter');
  for (const way of ['card', 'other']) assert.equal((await listed(`type=card_payment&paidWith=${way}`)).count, 0, 'a payment is in neither');
  for (const way of ['cash', '', 'card,other']) {
    assert.equal((await api.call('GET', `/transactions?paidWith=${way}`, undefined, { user: owner })).status, 400, way);
  }
});

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

test('the projection of each card and of all of them, leaving out one that owes nothing', async () => {
  const visa = await newCard();
  await newCard({ name: 'Paid', lastFour: '1111', statement: { closingDate: '2026-12-20', principal: 0, interestAndFees: 0, overduePrincipal: 0 } });
  await newCard({
    name: 'Loan', lastFour: '2222', loans: [{ amount: 1_200, annualRate: 0, payments: 12, paymentsBilled: 0 }],
    statement: { closingDate: '2026-12-20', principal: 0, interestAndFees: 0, overduePrincipal: 0 },
  });
  const before = await CreditCard.find({ userId: owner }).lean();
  const body = await get('/credit-cards/projection');
  assert.deepEqual([body.asOf, body.currency, body.months], ['2026-12-27', 'DOP', 12]);
  assert.deepEqual(body.cards.map((c: any) => c.name), ['Visa Gold', 'Loan']);
  const [{ cardId, statement, none, minimum, full }] = body.cards;
  assert.equal(cardId, visa);
  assert.deepEqual(statement, { remaining: 18_420, minimum: 1_920, dueDate: '2027-01-12', isOverdue: false });
  assert.deepEqual([none.interest, none.owedAtEnd, none.byMonth.length], [10_800, 29_220, 12]);
  assert.deepEqual([minimum.interest, minimum.paid, minimum.owedAtEnd], [6_825.6, 18_572.73, 6_672.87]);
  assert.deepEqual([full.interest, full.owedAtEnd], [0, 0]);
  assert.deepEqual(none.byMonth[0], { closingDate: '2027-01-20', interest: 900, fees: 0, loanInterest: 0, paid: 0, owed: 19_320 });
  for (const way of ['full', 'minimum', 'none']) {
    assert.deepEqual(Object.keys(body.total[way]).sort(), ['fees', 'interest', 'loanInterest', 'owedAtEnd', 'paid']);
    for (const key of Object.keys(body.total[way])) {
      const sum = body.cards.reduce((total: number, card: any) => total + card[way][key], 0);
      assert.ok(Math.abs(sum - body.total[way][key]) < 0.01, `${way} ${key}`);
    }
  }
  assert.deepEqual(await CreditCard.find({ userId: owner }).lean(), before, 'it changes nothing');
});

test('the projection takes 1 to 12 months, and its address is not taken for a card', async () => {
  assert.deepEqual((await get('/credit-cards/projection?months=1')).total.none, { interest: 0, fees: 0, loanInterest: 0, paid: 0, owedAtEnd: 0 });
  for (const months of ['0', '13', '1.5', 'x']) {
    assert.equal((await api.call('GET', `/credit-cards/projection?months=${months}`, undefined, { user: owner })).status, 400, months);
  }
});
