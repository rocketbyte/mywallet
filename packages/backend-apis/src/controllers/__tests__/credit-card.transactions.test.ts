/**
 * API tests for transactions linked to a credit card and the costs of a card in the budget.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/credit-card.transactions.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import mongoose from 'mongoose';

import { TOOL_EXECUTORS } from '../../services/chat/chat.tools';
import { Budget, Transaction } from '../../../../temporal-workflows/src/models';
import { ALICE, BOB, call, createCard, TX, createTx } from './support/card-api';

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
  const context = { wallet: { userId: ALICE, currency: 'USD', timezone: 'UTC' }, canSeeBudget: true, userText: '' };

  const summary: any = await TOOL_EXECUTORS.analyze_transactions(context, range);
  assert.equal(summary.total.sum, 100);
  const expenses: any = await TOOL_EXECUTORS.find_transactions(context, { ...range, type: 'expense' });
  assert.equal(expenses.transactions.length, 1);
  const income: any = await TOOL_EXECUTORS.find_transactions(context, { ...range, type: 'income' });
  assert.equal(income.noData, true);
  const all: any = await TOOL_EXECUTORS.find_transactions(context, range);
  assert.deepEqual(all.transactions.map((t: any) => t.type), ['expense']);
  assert.deepEqual([all.transactionCount, all.cardPaymentCount], [1, 2]);
  const payments: any = await TOOL_EXECUTORS.find_transactions(context, { ...range, type: 'card_payment' });
  assert.equal(payments.transactionCount, 2);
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
