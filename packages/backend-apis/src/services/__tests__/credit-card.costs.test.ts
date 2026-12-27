/**
 * Unit tests for what a card costs in a month and the charges the bank announces.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/credit-card.costs.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cardStatus, costsInMonth } from '../credit-card.calculator';
import { loanInstalments, type CardActivity } from '../credit-card.cycle';
import { annexCard, purchase, payment, APRIL, CLOSED_APRIL } from './support/annex-card';

// ---------------------------------------------------------------------------
// Monthly cost
// ---------------------------------------------------------------------------

test('month cost: the charges of the statement that closed in it', () => {
  const card = annexCard({ activity: APRIL });
  assert.equal(costsInMonth(card, 2013, 3, '2013-04-01'), 3_000, 'the entered statement');
  assert.equal(costsInMonth(card, 2013, 4, '2013-05-01'), 2_678.67);
});

test('month cost: avoidable interest is left out until the due date passes unpaid', () => {
  const card = annexCard({ activity: [payment('2013-04-15', 25_000)] });
  assert.equal(costsInMonth(card, 2013, 4, '2013-04-20'), 0);
  assert.equal(costsInMonth(card, 2013, 4, '2013-04-21'), 2_678.67);

  const paid = annexCard({ activity: [payment('2013-04-15', 53_000)] });
  assert.equal(costsInMonth(paid, 2013, 4, '2013-04-21'), 0);
});

test('month cost: only the new charges of a rolled statement, not the ones carried over', () => {
  const card = annexCard({
    terms: { ...annexCard().terms, lateFee: undefined, overLimitFee: undefined },
  });
  assert.equal(cardStatus(card, '2013-05-01').statement.interestAndFees, 6_500);
  assert.equal(costsInMonth(card, 2013, 4, '2013-05-01'), 3_500);
});

test('month cost: loan interest and the over-limit fee count before the closing day', () => {
  const card = annexCard({
    statement: { closingDate: '2026-05-31', principal: 0, charges: 0, overduePrincipal: 0 },
    loans: [{ amount: 1_200, annualRate: 24, payments: 12, paymentsBilled: 0 }],
  });
  assert.equal(costsInMonth(card, 2026, 6, '2026-06-01'), 24);
  assert.equal(costsInMonth(card, 2026, 6, '2026-06-30'), 24, 'closing on the last day of the month');
  assert.equal(costsInMonth(card, 2026, 6, '2026-07-01'), 24, 'the same once it closed');

  const over = { ...card, loans: [], activity: [purchase('2026-06-10', 103_000)] };
  assert.equal(costsInMonth(over, 2026, 6, '2026-06-30'), 115.5, '21 days over');
});

test('month cost: a missed due date adds interest and the late fee', () => {
  const card = annexCard({ statement: CLOSED_APRIL });
  assert.equal(costsInMonth(card, 2013, 5, '2013-05-20'), 0);
  assert.equal(costsInMonth(card, 2013, 5, '2013-05-21'), 6_652.08, '6,510 + 142.08');
});

test('month cost: after a missed due date the over-limit fee is still only the fee so far', () => {
  const card = annexCard({
    terms: { ...annexCard().terms, annualInterestRate: 0, lateFee: null },
    statement: { closingDate: '2013-05-31', principal: 103_000, charges: 0, overduePrincipal: 0 },
  });
  assert.equal(costsInMonth(card, 2013, 6, '2013-06-20'), 110, '20 days over');
  assert.equal(costsInMonth(card, 2013, 6, '2013-06-21'), 115.5, '21 days over, not the whole month');
  assert.equal(costsInMonth(card, 2013, 6, '2013-07-01'), 165, 'all 30 days once it closed');
});

test('missed interest and fees stay overdue after the next statement closes, until paid', () => {
  const card = annexCard({
    statement: { closingDate: '2013-05-31', principal: 0, charges: 3_000, overduePrincipal: 0 },
  });
  const isOverdue = (day: string, activity: CardActivity[] = []) =>
    cardStatus({ ...card, activity }, day).statement.isOverdue;

  assert.equal(isOverdue('2013-06-20'), false);
  assert.equal(isOverdue('2013-06-25'), true);
  assert.equal(isOverdue('2013-07-01'), true, 'still owed on the next statement');
  assert.equal(isOverdue('2013-08-01'), true, 'and on the one after');
  assert.equal(isOverdue('2013-07-02', [payment('2013-07-02', 2_999)]), true);
  assert.equal(isOverdue('2013-07-02', [payment('2013-07-02', 3_000)]), false);
  assert.equal(isOverdue('2013-07-01', [payment('2013-06-20', 3_000)]), false, 'paid on time');
});

test('a due day equal to the statement day still charges a missed minimum', () => {
  const card = annexCard({
    terms: {
      ...annexCard().terms,
      statementDay: 15,
      paymentDueDay: 15,
      lateFee: { type: 'fixed', value: 500 },
    },
    statement: { closingDate: '2026-01-15', principal: 1_200, charges: 0, overduePrincipal: 0 },
  });
  const onDueDate = cardStatus(card, '2026-02-15').statement;
  assert.deepEqual([onDueDate.dueDate, onDueDate.isOverdue], ['2026-02-15', false]);

  const missed = cardStatus(card, '2026-02-16').statement;
  assert.equal(missed.interestAndFees, 584, 'a month at 7% plus the late fee');
  assert.equal(missed.overduePrincipal, 100);
  assert.equal(missed.isOverdue, true);

  const paid = { ...card, activity: [payment('2026-02-15', 100)] };
  const minimumPaid = cardStatus(paid, '2026-02-16').statement;
  assert.deepEqual([minimumPaid.isOverdue, minimumPaid.overduePrincipal], [false, 0]);
  assert.ok(minimumPaid.interestAndFees < 100, 'interest only');
});

test('a tiny loan rate still spreads the loan evenly', () => {
  const [first] = loanInstalments({ amount: 12_000, annualRate: 1e-13, payments: 12, paymentsBilled: 0 });
  assert.deepEqual(first, { principal: 1_000, interest: 0 });
});

// ---------------------------------------------------------------------------
// Charges the bank announces
// ---------------------------------------------------------------------------

const charge = (kind: 'interest' | 'fee', date: string, amount: number): CardActivity => ({ date, amount, kind });

test('announced interest replaces the estimate and is not a purchase', () => {
  const estimated = cardStatus(annexCard({ activity: APRIL }), '2013-05-01').statement;
  const status = cardStatus(
    annexCard({ activity: [...APRIL, charge('interest', '2013-04-30', 2_700)] }),
    '2013-05-01',
  );
  assert.equal(estimated.interestAndFees, 2_678.67);
  assert.equal(status.statement.interestAndFees, 2_700);
  assert.equal(status.statement.principal, estimated.principal);
});

test('an announcement up to 5 days after the closing belongs to the cycle that closed', () => {
  const announced = (date: string) =>
    cardStatus(annexCard({ activity: [...APRIL, charge('interest', date, 2_700)] }), '2013-05-10');
  assert.equal(announced('2013-05-05').statement.interestAndFees, 2_700);
  const next = announced('2013-05-06');
  assert.equal(next.statement.interestAndFees, 2_678.67, 'day 6 belongs to the next cycle');
  assert.equal(next.expectedCharges.interest, 2_700);
  assert.equal(next.balance.interestAndFees, 5_378.67, 'and is owed already');
});

test('announced charges leave the month’s costs: their transaction is an expense already', () => {
  const unpaid = (activity: CardActivity[]) => costsInMonth(annexCard({ activity }), 2013, 4, '2013-05-06');
  const before = unpaid([]);
  assert.ok(before > 0);
  const { interest, lateFee, overLimitFee, total } = cardStatus(annexCard(), '2013-04-30').expectedCharges;
  assert.equal(before, total);
  assert.equal(unpaid([charge('interest', '2013-04-30', interest)]), lateFee + overLimitFee);
  assert.equal(unpaid([charge('interest', '2013-04-30', interest), charge('fee', '2013-05-02', 90)]), 0);
});

test('a charge announced for the entered statement is not billed again', () => {
  const late = annexCard({ activity: [charge('interest', '2013-04-02', 3_000)] });
  assert.equal(cardStatus(late, '2013-04-03').balance.total, 53_000);
  assert.equal(costsInMonth(annexCard(), 2013, 3, '2013-04-03'), 3_000);
  assert.equal(costsInMonth(late, 2013, 3, '2013-04-03'), 0);
});
