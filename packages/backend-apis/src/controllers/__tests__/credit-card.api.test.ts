/**
 * API tests for credit cards.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/controllers/__tests__/credit-card.api.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CreditCard, Tenant, TenantMembership, Transaction } from '../../../../temporal-workflows/src/models';
import { ALICE, api, BOB, call, CARD, createCard, TX, createTx } from './support/card-api';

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

test('sensitive data never reaches an error message', async () => {
  const res = await fetch(`${api.base}/credit-cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': ALICE },
    body: `{"cvv":'123'}`,
  });
  assert.equal(res.status, 400);
  assert.doesNotMatch(await res.text(), /123/);
});

test('a deeply nested body is a 400, not a crash', async () => {
  const res = await fetch(`${api.base}/credit-cards`, {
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
    assert.doesNotMatch(JSON.stringify(res.body), /4111|822463/);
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

/** The terms and today's balance, as someone reads them in their bank's app. */
const { statement: _statement, ...TERMS } = CARD;

test('a card needs only its terms and the balance of today, or what is available', async () => {
  for (const balance of [{ owed: 2_400 }, { available: 7_600 }]) {
    const { body, status } = await call('POST', '/credit-cards', { ...TERMS, balance });
    assert.equal(status, 201, JSON.stringify(body));
    const card = body.creditCard;
    assert.equal(card.balance.owed, 2_400);
    assert.equal(card.balance.isStatementKnown, false);
    assert.equal(card.statement.closingDate, '2026-06-10');
    assert.equal(card.status.statement.dueDate, '2026-06-30');
    assert.equal(card.status.statement.remaining.total, 2_400);
    assert.equal(card.status.statement.remainingMinimum, 200);
    assert.equal(card.status.expectedCharges.interest, 120);
  }
  const all = (await call('GET', '/transactions')).body;
  assert.equal(all.pagination.total, 0, 'the debt is not recorded as spending');
});

test('an email that arrives after the balance does not count twice', async () => {
  const { body } = await call('POST', '/credit-cards', { ...TERMS, balance: { owed: 2_400 } });
  const read = async () => (await call('GET', `/credit-cards/${body.creditCard.id}`)).body.creditCard.status;
  await createTx({ amount: 400, creditCardId: body.creditCard.id });
  assert.equal((await read()).balance.total, 2_400);
  assert.equal((await read()).statement.remaining.total, 2_000);

  await createTx({ amount: 300, creditCardId: body.creditCard.id, transactionDate: new Date(2026, 5, 15, 13).toISOString() });
  assert.equal((await read()).balance.total, 2_700);
});

test('a new balance corrects the card, and the statement makes it exact', async () => {
  const card = await createCard({
    statement: { closingDate: '2026-05-10', principal: 5_000, interestAndFees: 0 },
    loans: [{ name: 'Phone', amount: 1_200, annualRate: 0, payments: 12, paymentsBilled: 3 }],
  });
  const patch = async (body: object) => {
    const res = await call('PATCH', `/credit-cards/${card.id}`, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.creditCard;
  };
  const corrected = await patch({ balance: { owed: 6_000 } });
  assert.equal(corrected.status.balance.total, 6_000);
  assert.equal(corrected.loans[0].paymentsBilled, 4);

  const exact = await patch({ statement: { closingDate: '2026-06-10', principal: 5_100, interestAndFees: 250 } });
  assert.equal(exact.balance.isStatementKnown, true);
  assert.equal(exact.status.balance.total, 6_000);
  assert.equal(exact.status.statement.remaining.total, 5_350);
  assert.equal(exact.loans[0].paymentsBilled, 4, 'not advanced twice');

  const updated = await patch({ balance: { owed: 350 } });
  assert.equal(updated.balance.isStatementKnown, true);
  assert.deepEqual(updated.status.balance, { total: 350, interestAndFees: 0, principal: 350 });

  const moved = await patch({ statementDay: 5, balance: { available: 9_000 } });
  assert.equal(moved.statement.closingDate, '2026-06-05');
  assert.equal(moved.status.balance.total, 1_000);
});

test('a balance that makes no sense is a 400', async () => {
  const card = await createCard();
  for (const balance of [{}, { owed: 1, available: 1 }, { owed: 'x' }, { owed: 100, interestAndFees: 101 }, { owed: 1, cvv: 1 }]) {
    assert.equal((await call('POST', '/credit-cards', { ...TERMS, balance })).status, 400, JSON.stringify(balance));
    assert.equal((await call('PATCH', `/credit-cards/${card.id}`, { balance })).status, 400, JSON.stringify(balance));
  }
  assert.equal((await call('POST', '/credit-cards', TERMS)).status, 400);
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
