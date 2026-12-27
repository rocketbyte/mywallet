/**
 * API tests for credit cards, over the real routers and wallet middleware with
 * a fake signed-in user. "Today" is 15 June 2026.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/credit-card.api.test.ts
 */
import 'reflect-metadata';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import budgetRoutes from '../../routes/budget.routes';
import creditCardRoutes from '../../routes/credit-card.routes';
import transactionRoutes from '../../routes/transaction.routes';
import { TOOL_EXECUTORS } from '../../services/chat/chat.tools';
import { walletContext } from '../../auth/wallet-context';
import { loggableInput } from '../../utils/logger';
import { errorHandler } from '../../middleware/error-handler';
import {
  Budget,
  CreditCard,
  Tenant,
  TenantMembership,
  Transaction,
} from '../../../../temporal-workflows/src/models';

const ALICE = String(new mongoose.Types.ObjectId());
const BOB = String(new mongoose.Types.ObjectId());

let mongod: MongoMemoryServer;
let server: Server;
let base: string;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 5, 15, 12) });
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = req.header('x-test-user')!;
    req.user = { id, tenantId: `own-${id}`, dataOwnerId: id } as never;
    next();
  });
  app.use(walletContext);
  app.use('/credit-cards', creditCardRoutes);
  app.use('/transactions', transactionRoutes);
  app.use('/budgets', budgetRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  mock.timers.reset();
});

beforeEach(async () => {
  await Promise.all(
    [Budget, CreditCard, Tenant, TenantMembership, Transaction].map((m) =>
      (m as mongoose.Model<any>).deleteMany({}),
    ),
  );
});

async function call(
  method: string,
  path: string,
  body?: unknown,
  { user = ALICE, wallet }: { user?: string; wallet?: string } = {},
): Promise<{ status: number; body: any }> {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-test-user': user,
      ...(wallet && { 'x-wallet-id': wallet }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

/** Closed on 10 June with nothing owed; due 30 June. */
const CARD = {
  name: 'Everyday',
  network: 'visa',
  lastFour: '4242',
  creditLimit: 10_000,
  annualInterestRate: 60,
  statementDay: 10,
  paymentDueDay: 30,
  statement: { closingDate: '2026-06-10', principal: 0, interestAndFees: 0 },
};

async function createCard(over: object = {}, user = ALICE): Promise<any> {
  const res = await call('POST', '/credit-cards', { ...CARD, ...over }, { user });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.creditCard;
}

const TX = {
  merchant: 'Shop',
  amount: 100,
  category: 'shopping',
  transactionDate: new Date(2026, 5, 12, 12).toISOString(),
};

async function createTx(over: object = {}): Promise<any> {
  const res = await call('POST', '/transactions', { ...TX, ...over });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.transaction;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

test('create, list, read, edit and delete a card', async () => {
  const optional = {
    issuer: 'Bank',
    cardholderName: 'A. Person',
    expiry: '2029-08',
    color: '#6B46C1',
    lateFee: { type: 'fixed', value: 20 },
    overLimitFee: { type: 'rate', value: 66 },
  };
  const card = await createCard(optional);
  for (const [field, value] of Object.entries(optional)) assert.deepEqual(card[field], value);
  assert.equal(card.minimumPaymentShare, 1 / 12);
  assert.equal((await createCard({ minimumPaymentShare: 0.05 }, BOB)).minimumPaymentShare, 0.05);
  assert.equal(card.status.statement.dueDate, '2026-06-30');

  const list = await call('GET', '/credit-cards');
  assert.deepEqual(list.body.creditCards.map((c: any) => c.id), [card.id]);

  const edited = await call('PATCH', `/credit-cards/${card.id}`, { name: 'Travel', issuer: null });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.creditCard.name, 'Travel');
  assert.equal(edited.body.creditCard.issuer, null);
  assert.deepEqual(edited.body.creditCard.lateFee, { type: 'fixed', value: 20 }, 'left as it was');

  assert.equal((await call('DELETE', `/credit-cards/${card.id}`)).status, 200);
  assert.equal((await call('GET', `/credit-cards/${card.id}`)).status, 404);
  assert.deepEqual((await call('GET', '/credit-cards')).body, { creditCards: [] });
});

test("another tenant's card is a 404 everywhere and stays unchanged", async () => {
  const card = await createCard();
  const asBob = { user: BOB };
  const path = `/credit-cards/${card.id}`;
  assert.equal((await call('GET', path, undefined, asBob)).status, 404);
  assert.equal((await call('GET', `${path}/payment-preview?amount=5`, undefined, asBob)).status, 404);
  assert.equal((await call('PATCH', path, { name: 'Mine' }, asBob)).status, 404);
  assert.equal((await call('DELETE', path, undefined, asBob)).status, 404);
  assert.deepEqual((await call('GET', '/credit-cards', undefined, asBob)).body.creditCards, []);
  assert.deepEqual((await call('GET', path)).body.creditCard, card);
  assert.equal((await call('GET', '/credit-cards/not-an-id')).status, 404);
});

test('members of a shared wallet can read cards but not change them', async () => {
  const card = await createCard();
  const tenant = await Tenant.create({ primaryUserId: ALICE, type: 'individual', name: 'Shared' });
  await TenantMembership.create({
    tenantId: tenant._id,
    userId: BOB,
    invitedBy: ALICE,
    role: 'member',
    status: 'active',
  });
  const asMember = { user: BOB, wallet: String(tenant._id) };
  const path = `/credit-cards/${card.id}`;

  assert.equal((await call('GET', path, undefined, asMember)).status, 200);
  assert.equal((await call('GET', `${path}/payment-preview?amount=5`, undefined, asMember)).status, 200);
  assert.equal((await call('POST', '/credit-cards', CARD, asMember)).status, 403);
  assert.equal((await call('PATCH', path, { name: 'Mine' }, asMember)).status, 403);
  assert.equal((await call('DELETE', path, undefined, asMember)).status, 403);
  assert.equal(await CreditCard.countDocuments({ name: 'Everyday' }), 1);
});

test('sensitive data is rejected and nothing is stored', async () => {
  const bodies = [
    { name: '4111 1111 1111 1111' },
    { name: 'card 4111-1111-1111-1111 main' },
    { cardholderName: '4111.1111.1111.1111' },
    { name: '4111x1111x1111x1111' },
    { name: 'Visa CVV 123' },
    { issuer: 'My bank, PIN: 9876' },
    { cardholderName: 'Ana cvc2-123' },
    { issuer: '４１１１１１１１１１１１１１１１' },
    { lastFour: '4111111111111111' },
    { creditLimit: 4111111111111111 },
    { loans: [{ name: '378282246310005', amount: 1, annualRate: 0, payments: 1, paymentsBilled: 0 }] },
    { cvv: '123' },
    { pin: 1234 },
    { statement: { ...CARD.statement, securityCode: '123' } },
  ];
  const card = await createCard();
  for (const extra of bodies) {
    const label = JSON.stringify(extra);
    assert.equal((await call('POST', '/credit-cards', { ...CARD, ...extra })).status, 400, label);
    assert.equal((await call('PATCH', `/credit-cards/${card.id}`, extra)).status, 400, label);
  }
  assert.equal(await CreditCard.countDocuments({}), 1);
  assert.deepEqual((await call('GET', `/credit-cards/${card.id}`)).body.creditCard, card);
});

test('ordinary names with digits are accepted', async () => {
  for (const name of ['Visa 4242', 'Shopping 1234', 'Gold 2026 (4242)', 'Pinnacle 500', 'Mi NIP']) {
    await createCard({ name });
  }
});

test('sensitive data never reaches the request log or an error message', async () => {
  const body = { name: '4111 1111 1111 1111', cvv: '123' };
  assert.equal(loggableInput('/api/credit-cards', body), '[REDACTED]');
  assert.equal(loggableInput('/api/Credit-Cards/abc', body), '[REDACTED]');
  assert.deepEqual(
    loggableInput('/api/transactions', { merchant: 'Shop', note: 'card 4111-1111-1111-1111' }),
    { merchant: 'Shop', note: '[REDACTED]' },
  );

  const res = await fetch(`${base}/credit-cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ALICE },
    body: `{"cvv":'123'}`,
  });
  assert.equal(res.status, 400);
  assert.doesNotMatch(await res.text(), /123/);
});

test('a deeply nested body is a 400, not a crash', async () => {
  const res = await fetch(`${base}/credit-cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ALICE },
    body: `{"name":${'['.repeat(20_000)}${']'.repeat(20_000)}}`,
  });
  assert.equal(res.status, 400);
  assert.equal((await call('GET', '/credit-cards')).status, 200);
});

test('a transaction with a full card number is rejected; a bank account is not', async () => {
  for (const extra of [{ account: '4111111111111111' }, { note: 'paid with 4111 1111 1111 1111' }]) {
    assert.equal((await call('POST', '/transactions', { ...TX, ...extra })).status, 400);
  }
  assert.equal(await Transaction.countDocuments({}), 0);

  // Next to an expiry or a code, sent as a number, or in another text field.
  for (const extra of [
    { note: '4111 1111 1111 1111 12/29' },
    { note: '4111111111111111 123' },
    { merchant: 'card 3782 822463 10005 exp 09/28' },
    { note: 4111111111111111 },
    { account: 4111111111111111 },
    { currency: '4111111111111111' },
    { note: { a: '4111 1111 1111 1111' } },
    { merchant: ['4111 1111 1111 1111'] },
    { amount: '4111 1111 1111 1111' },
  ]) {
    const res = await call('POST', '/transactions', { ...TX, ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.doesNotMatch(JSON.stringify(loggableInput('/api/transactions', extra)), /4111|822463/);
  }
  assert.equal(await Transaction.countDocuments({}), 0);

  const tx = await createTx({ account: 'DO28BAGR00000001212453611324', note: 'ref 4111111111111112' });
  assert.equal((await call('PATCH', `/transactions/${tx.id}`, { note: '4111111111111111' })).status, 400);
});

test('invalid terms and statements are a 400', async () => {
  const bodies = [
    { network: 'store' },
    { lastFour: '42' },
    { creditLimit: 0 },
    { statementDay: 32 },
    { paymentDueDay: 0 },
    { annualInterestRate: -1 },
    { expiry: '2029-13' },
    { statement: { ...CARD.statement, closingDate: '2026-02-30' } },
    { statement: { ...CARD.statement, closingDate: '2026-06-09' } }, // not the statement day
    { statement: { ...CARD.statement, closingDate: '2026-07-10' } }, // future
    { statement: { ...CARD.statement, closingDate: '2024-06-10' } }, // too old
    { statement: { ...CARD.statement, overduePrincipal: 1 } }, // more than principal
    { loans: [{ amount: 100, annualRate: 0, payments: 2, paymentsBilled: 3 }] },
  ];
  for (const extra of bodies) {
    const res = await call('POST', '/credit-cards', { ...CARD, ...extra });
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.equal(res.body.error, 'ValidationError');
  }
  assert.equal(await CreditCard.countDocuments({}), 0);
});

test('payment preview splits the amount and changes nothing', async () => {
  const card = await createCard({
    creditLimit: 200_000,
    statement: { closingDate: '2026-06-10', principal: 103_000, interestAndFees: 9_946.25 },
  });
  const path = `/credit-cards/${card.id}`;
  const { body } = await call('GET', `${path}/payment-preview?amount=12000`);
  assert.equal(body.preview.toInterestAndFees, 9_946.25);
  assert.equal(body.preview.toPrincipal, 2_053.75);
  assert.equal(body.preview.coversMinimum, false);
  assert.deepEqual((await call('GET', path)).body.creditCard, card);
  assert.equal(await Transaction.countDocuments({}), 0);

  for (const amount of ['', '0', '-5', 'abc', '1&amount=2']) {
    assert.equal((await call('GET', `${path}/payment-preview?amount=${amount}`)).status, 400, amount);
  }
});

test('the balance follows linked transactions, and a newer statement replaces the start', async () => {
  const card = await createCard({
    statement: { closingDate: '2026-05-10', principal: 0, interestAndFees: 0 },
    loans: [
      { name: 'Phone', amount: 1_200, annualRate: 0, payments: 12, paymentsBilled: 3 },
      { name: 'Done', amount: 100, annualRate: 0, payments: 2, paymentsBilled: 2 },
    ],
  });
  await createTx({ amount: 200, creditCardId: card.id });

  const before = (await call('GET', `/credit-cards/${card.id}`)).body.creditCard.status;
  assert.equal(before.statement.closingDate, '2026-06-10');
  assert.equal(before.statement.isEstimated, true);
  assert.equal(before.statement.fullAmount, 100, 'the plan instalment');
  assert.equal(before.balance.total, 300);

  const { body } = await call('PATCH', `/credit-cards/${card.id}`, {
    statement: { closingDate: '2026-06-10', principal: 640, interestAndFees: 10 },
  });
  assert.equal(body.creditCard.status.statement.isEstimated, false);
  assert.equal(body.creditCard.status.statement.fullAmount, 650);
  assert.equal(body.creditCard.status.balance.total, 850);
  assert.deepEqual(
    body.creditCard.loans.map((l: any) => [l.name, l.paymentsBilled]),
    [['Phone', 4]],
    'the plan advanced one instalment and the finished one is gone',
  );
});

test('the statement day only changes together with a matching statement', async () => {
  const card = await createCard();
  const path = `/credit-cards/${card.id}`;
  assert.equal((await call('PATCH', path, { statementDay: 5 })).status, 400);
  const statement = { closingDate: '2026-06-05', principal: 0, interestAndFees: 0 };
  const res = await call('PATCH', path, { statementDay: 5, statement });
  assert.equal(res.status, 200);
  assert.equal(res.body.creditCard.status.statement.nextClosingDate, '2026-07-05');
});

// ---------------------------------------------------------------------------
// Linked transactions
// ---------------------------------------------------------------------------

test("linking to another tenant's card, or an unknown one, is a 400 and stores nothing", async () => {
  const bobs = await createCard({}, BOB);
  for (const creditCardId of [bobs.id, String(new mongoose.Types.ObjectId()), 'nope', '', { $ne: 1 }, 7]) {
    const label = JSON.stringify(creditCardId);
    assert.equal((await call('POST', '/transactions', { ...TX, creditCardId })).status, 400, label);
  }
  assert.equal((await call('POST', '/transactions', { ...TX, cardRole: 'payment' })).status, 400);
  assert.equal((await call('POST', '/transactions', { ...TX, cardRole: 'gift' })).status, 400);
  assert.equal(await Transaction.countDocuments({}), 0);

  const tx = await createTx();
  assert.equal((await call('PATCH', `/transactions/${tx.id}`, { creditCardId: bobs.id })).status, 400);
  assert.equal((await Transaction.findById(tx.id).lean())!.creditCardId, undefined);
});

test('buying and then paying counts the expense once, and both stay in the list', async () => {
  await Budget.create({
    userId: ALICE,
    year: 2026,
    month: 6,
    totalBudget: 1_000,
    categories: [{ category: 'shopping', budgetAmount: 500 }],
  });
  const card = await createCard();
  await createTx({ creditCardId: card.id });
  await createTx({ creditCardId: card.id, cardRole: 'payment', isFixedExpense: true });
  await createTx({ creditCardId: card.id, cardRole: 'payment', amount: 10 });
  // Some banks report the same payment as money entering the card.
  await createTx({ creditCardId: card.id, cardRole: 'payment', transactionType: 'credit', amount: 5 });

  const balance = (await call('GET', '/transactions/balance')).body;
  assert.equal(balance.debits, 100);
  assert.equal(balance.credits, 0);
  assert.equal(balance.variableExpenses, 100);
  assert.deepEqual(balance.byCategory, [{ category: 'shopping', spent: 100 }]);

  const { budget } = (await call('GET', '/budgets/current')).body;
  assert.equal(budget.totalSpent, 100);
  assert.equal(budget.balance, 900);
  assert.equal(budget.categories[0].spent, 100);
  assert.equal(budget.categories[0].transactionCount, 1);

  assert.equal((await call('GET', '/transactions/fixed-expenses')).body.total, 0);
  const pace = (await call('GET', '/transactions/spending-pace')).body;
  assert.equal(pace.dailyAverage, 6.67);
  assert.equal(pace.reservedForFixed, 0);

  const { transactions } = (await call('GET', '/transactions')).body;
  assert.deepEqual(
    transactions.map((t: any) => t.cardRole).sort(),
    ['payment', 'payment', 'payment', 'purchase'],
  );
  const { status } = (await call('GET', `/credit-cards/${card.id}`)).body.creditCard;
  assert.equal(status.balance.total, -15);
});

test('the assistant neither sums card payments nor calls them expenses', async () => {
  const card = await createCard();
  await createTx({ creditCardId: card.id });
  await createTx({ creditCardId: card.id, cardRole: 'payment' });
  await createTx({ creditCardId: card.id, cardRole: 'payment', transactionType: 'credit' });
  const range = { startDate: '2026-06-01', endDate: '2026-06-30' };

  const summary: any = await TOOL_EXECUTORS.get_spending_summary(ALICE, range);
  assert.equal(summary.total.expense, 100);
  const expenses: any = await TOOL_EXECUTORS.query_transactions(ALICE, { ...range, type: 'expense' });
  assert.equal(expenses.count, 1);
  const income: any = await TOOL_EXECUTORS.query_transactions(ALICE, { ...range, type: 'income' });
  assert.equal(income.count, 0);
  const all: any = await TOOL_EXECUTORS.query_transactions(ALICE, range);
  assert.deepEqual(all.transactions.map((t: any) => t.type).sort(), ['card_payment', 'card_payment', 'expense']);
});

test('clearing the card also clears the payment mark; other edits keep both', async () => {
  const card = await createCard();
  const other = await createCard({ lastFour: '9999' });
  const tx = await createTx({ creditCardId: card.id, cardRole: 'payment' });
  const patch = async (body: object) => (await call('PATCH', `/transactions/${tx.id}`, body)).body.transaction;

  const renamed = await patch({ note: 'June' });
  assert.deepEqual([renamed.creditCardId, renamed.cardRole], [card.id, 'payment']);
  const moved = await patch({ creditCardId: other.id });
  assert.deepEqual([moved.creditCardId, moved.cardRole], [other.id, 'payment']);

  const cleared = await patch({ creditCardId: null });
  assert.deepEqual([cleared.creditCardId, cleared.cardRole], [undefined, undefined]);
  assert.equal((await call('GET', '/transactions/balance')).body.debits, 100);
});

test('deleting a card keeps its old payments out of the expenses', async () => {
  const card = await createCard();
  const tx = await createTx({ creditCardId: card.id, cardRole: 'payment' });
  await call('DELETE', `/credit-cards/${card.id}`);

  // An app that sends the whole transaction back must not turn it into an expense.
  const { body } = await call('PATCH', `/transactions/${tx.id}`, { note: 'x', creditCardId: null });
  assert.deepEqual([body.transaction.creditCardId, body.transaction.cardRole], [undefined, 'payment']);
  assert.equal((await call('GET', '/transactions/balance')).body.debits, 0);

  await call('PATCH', `/transactions/${tx.id}`, { cardRole: 'purchase' });
  assert.equal((await call('GET', '/transactions/balance')).body.debits, 100, 'only on request');
});

test('registering a card links what was stored before it', async () => {
  const purchase = await createTx({ account: '****4242' });
  const payment = await createTx({ account: '4242', category: 'transfer' });
  const unrelated = await createTx({ account: '14243' });
  const card = await createCard();

  const read = async (id: string) => (await call('GET', `/transactions/${id}`)).body.transaction;
  assert.deepEqual(
    [(await read(purchase.id)).creditCardId, (await read(purchase.id)).cardRole],
    [card.id, 'purchase'],
  );
  assert.equal((await read(payment.id)).cardRole, 'payment');
  assert.equal((await read(unrelated.id)).creditCardId, undefined);

  // A second card with the same digits makes them ambiguous.
  const later = await createTx({ account: '4242' });
  await createCard({ name: 'Twin' });
  assert.equal((await read(later.id)).creditCardId, undefined);
});

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

test('card costs reduce the balance without counting as spending', async () => {
  await Budget.create({
    userId: ALICE,
    year: 2026,
    month: 6,
    totalBudget: 1_000,
    categories: [{ category: 'other', budgetAmount: 1_000 }],
  });
  const read = async () => (await call('GET', '/budgets/current')).body.budget;
  assert.deepEqual([(await read()).cardCosts, (await read()).balance], [0, 1_000]);

  await createCard({ statement: { closingDate: '2026-06-10', principal: 900, interestAndFees: 120 } });
  await createCard({ statement: { closingDate: '2026-06-10', principal: 900, interestAndFees: 7 } }, BOB);
  const budget = await read();
  assert.equal(budget.cardCosts, 120);
  assert.equal(budget.balance, 880);
  assert.equal(budget.totalSpent, 0);
  assert.equal(budget.categories[0].spent, 0);
});

test('interest that can still be avoided is not in the budget', async () => {
  await Budget.create({ userId: ALICE, year: 2026, month: 6, totalBudget: 1_000, categories: [] });
  // Closes again on 20 June. Due on the 16th: still avoidable. On the 14th: missed.
  const statement = { closingDate: '2026-05-20', principal: 1_200, interestAndFees: 0 };
  const card = await createCard({ statementDay: 20, paymentDueDay: 16, statement });
  const costs = async () => (await call('GET', '/budgets/current')).body.budget.cardCosts;

  assert.equal(await costs(), 0);
  assert.equal(card.status.expectedCharges.interest, 60, 'shown on the card instead');

  await call('PATCH', `/credit-cards/${card.id}`, { paymentDueDay: 14 });
  assert.equal(await costs(), 60);
});
