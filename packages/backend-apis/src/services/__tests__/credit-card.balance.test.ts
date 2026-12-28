/**
 * What to pay and how much is interest, from the balance the bank shows today.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/credit-card.balance.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { lastClosingDate, startFromBalance, type BankBalance } from '../credit-card.balance';
import { cardStatus, previewPayment } from '../credit-card.calculator';
import type { CardActivity, CardStatement } from '../credit-card.cycle';
import { payment, purchase } from './support/annex-card';

/** 50,000 limit, 60% a year; closes on the 5th, due on the 28th. */
const TERMS = { creditLimit: 50_000, annualInterestRate: 60, statementDay: 5, paymentDueDay: 28, minimumPaymentShare: 1 / 12 };
const STATEMENT = { closingDate: '2026-12-05', principal: 20_000, charges: 1_000, overduePrincipal: 0 };
const DAY = '2026-12-27';

function start(
  { statement, ...balance }: { owed: number; day?: string; interestAndFees?: number; statement?: CardStatement },
  before: CardActivity[] = [],
  after: CardActivity[] = [],
) {
  const card = { terms: TERMS, loans: [], statement: statement ?? { ...STATEMENT, principal: 0, charges: 0 } };
  const bank: BankBalance = { day: DAY, interestAndFees: 0, isStatementKnown: !!statement, ...balance };
  return startFromBalance(card, bank, before, after);
}

test('the balance alone: what avoids interest, the minimum and the interest of paying nothing', () => {
  const { statement, balance, availableCredit, expectedCharges } = cardStatus(start({ owed: 27_500 }), DAY);
  assert.equal(balance.total, 27_500);
  assert.equal(availableCredit, 22_500);
  assert.equal(statement.dueDate, '2026-12-28');
  assert.equal(statement.remaining.total, 27_500);
  assert.equal(statement.remainingMinimum, 2_291.67);
  assert.equal(expectedCharges.interest, 1_375);
});

test('each payment is split between interest and debt', () => {
  const card = start({ owed: 27_500, statement: STATEMENT }, [purchase('2026-12-10', 3_000)]);
  assert.equal(cardStatus(card, DAY).balance.total, 27_500);
  assert.equal(cardStatus(card, DAY).statement.remaining.total, 21_000, 'the later purchases are not due yet');
  const rows = [
    [2_666.67, 1_000, 1_666.67, 24_833.33, 973.12],
    [10_000, 1_000, 9_000, 17_500, 854.84],
    [21_000, 1_000, 20_000, 6_500, 0],
  ];
  for (const [amount, interest, debt, left, next] of rows) {
    const preview = previewPayment(card, amount, DAY);
    assert.deepEqual(
      [preview.toInterestAndFees, preview.toPrincipal, preview.remainingBalance, preview.expectedCharges.interest],
      [interest, debt, left, next],
      String(amount),
    );
  }
});

test('with the statement known, a lower balance means a payment that was not recorded', () => {
  const { balance, statement } = cardStatus(start({ owed: 16_000, statement: STATEMENT }), DAY);
  assert.deepEqual(balance, { total: 16_000, interestAndFees: 0, principal: 16_000 });
  assert.equal(statement.paid, 5_000);
  assert.equal(statement.remainingMinimum, 0);

  const paidInFull = start({ owed: 500, day: '2026-12-30', statement: STATEMENT }, [purchase('2026-12-29', 500)]);
  const late = cardStatus(paidInFull, '2026-12-30');
  assert.equal(late.expectedCharges.total, 0, 'it is taken as paid on time');
  assert.equal(late.statement.isOverdue, false);
});

test('a record from before the balance changes what is due, never the debt', () => {
  for (const statement of [undefined, STATEMENT]) {
    const card = start({ owed: 27_500, statement }, [purchase('2026-12-10', 1_200), payment('2026-12-12', 5_000)]);
    assert.equal(cardStatus(card, DAY).balance.total, 27_500);
  }
  const recorded = cardStatus(start({ owed: 27_500 }, [purchase('2026-12-10', 1_200)]), DAY);
  assert.equal(recorded.statement.remaining.total, 26_300, 'a purchase of this cycle is not due yet');
});

test('what happens after the balance adds to it', () => {
  const later = [purchase('2026-12-28', 500), payment('2026-12-28', 27_500)];
  const { balance, statement, expectedCharges } = cardStatus(start({ owed: 27_500 }, [], later), '2026-12-28');
  assert.equal(balance.total, 500);
  assert.equal(statement.remaining.total, 0);
  assert.equal(expectedCharges.interest, 0);
});

test('entered after the due date, it raises no alarm, but counts the interest', () => {
  const card = start({ owed: 27_500, interestAndFees: 900, day: '2026-12-30' });
  const { statement, balance, availableCredit, expectedCharges } = cardStatus(card, '2026-12-30');
  assert.equal(statement.isOverdue, false);
  assert.equal(expectedCharges.interest, 1_330);
  assert.deepEqual(balance, { total: 27_500, interestAndFees: 900, principal: 26_600 });
  assert.equal(availableCredit, 22_500);
  assert.equal(cardStatus(card, '2027-01-10').statement.isOverdue, false, 'nor on the next statement');
});

test('a payment recorded before the balance can already cover the minimum', () => {
  const remaining = (paid: number) =>
    cardStatus(start({ owed: 10_000 }, [payment('2026-12-20', paid)]), DAY).statement.remainingMinimum;
  assert.equal(remaining(2_000), 0);
  assert.equal(remaining(100), 833.33);
});

test('money in the user’s favour, and a card over its limit', () => {
  const favour = cardStatus(start({ owed: -800 }), DAY);
  assert.equal(favour.balance.total, -800);
  assert.equal(favour.statement.remaining.total, 0);
  assert.equal(cardStatus(start({ owed: 51_000 }), DAY).overLimit.excess, 1_000);
});

test('the statement in force closed before the day, also in short months', () => {
  assert.equal(lastClosingDate('2026-12-27', 5), '2026-12-05');
  assert.equal(lastClosingDate('2026-12-05', 5), '2026-11-05');
  assert.equal(lastClosingDate('2026-03-10', 31), '2026-02-28');
});
