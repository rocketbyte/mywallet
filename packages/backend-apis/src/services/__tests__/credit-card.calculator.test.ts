/**
 * Unit tests for the card calculation. The first four tests reproduce annexes I–IV
 * of the regulator's method, one month after the other on the same card.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/credit-card.calculator.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cardStatus, previewPayment } from '../credit-card.calculator';
import { dueDateAfter, loanInstalments, minimumPayment, nextClosingDate, type CardStatement } from '../credit-card.cycle';
import { CLOSED_MARCH, annexCard, purchase, payment, APRIL, CLOSED_APRIL } from './support/annex-card';

// ---------------------------------------------------------------------------
// Annexes
// ---------------------------------------------------------------------------

test('annex I: first statement, no interest, minimum 7,166.67', () => {
  const { statement } = cardStatus(annexCard(), '2013-04-01');
  assert.equal(statement.fullAmount, 53_000);
  assert.equal(statement.minimumPayment, 7_166.67);
  assert.equal(statement.dueDate, '2013-04-20');
});

// Annex II also books a 500 replacement charge, which a user records by hand.

test('annex II: interest on the average daily billed principal, purchases excluded', () => {
  const status = cardStatus(annexCard({ activity: APRIL }), '2013-05-01');
  assert.equal(status.statement.closingDate, '2013-04-30');
  assert.equal(status.statement.principal, 93_000);
  assert.equal(status.statement.interestAndFees, 2_678.67);
  assert.equal(status.statement.overduePrincipal, 0, 'the minimum was paid');
  // 10,928.67 in the annex, which includes its 500 charge.
  assert.equal(status.statement.minimumPayment, 10_428.67);
});


test('annex III: late fee 142.08, over-limit fee 115.50 and overdue principal', () => {
  const card = annexCard({ statement: CLOSED_APRIL, activity: [purchase('2013-05-11', 10_000)] });
  assert.equal(cardStatus(card, '2013-05-01').statement.minimumPayment, 10_928.67);

  const onClosingDay = cardStatus(card, '2013-05-31');
  assert.deepEqual(onClosingDay.expectedCharges, {
    interest: 6_510,
    lateFee: 142.08,
    overLimitFee: 115.5,
    loanInterest: 0,
    total: 6_767.58,
  });
  assert.equal(onClosingDay.overLimit.daysOver, 21);
  assert.equal(onClosingDay.overLimit.feeToDate, 115.5);

  const { statement } = cardStatus(card, '2013-06-01');
  assert.equal(statement.principal, 103_000);
  assert.equal(statement.interestAndFees, 9_946.25);
  assert.equal(statement.fullAmount, 112_946.25);
  assert.equal(statement.overduePrincipal, 7_750);
  assert.equal(statement.minimumPayment, 25_633.75);
});

test('annex IV: paid in full on time, so no interest; the over-limit fee stays', () => {
  const card = annexCard({
    statement: {
      closingDate: '2013-05-31',
      principal: 103_000,
      charges: 9_946.25,
      overduePrincipal: 7_750,
    },
    activity: [payment('2013-06-19', 112_946.25), purchase('2013-06-24', 45_000)],
  });
  const { statement } = cardStatus(card, '2013-07-01');
  assert.equal(statement.principal, 45_000);
  assert.equal(statement.interestAndFees, 99);
  assert.equal(statement.minimumPayment, 3_849);
});

// ---------------------------------------------------------------------------
// Cycle dates
// ---------------------------------------------------------------------------

test('a day missing from a month falls on its last day and comes back afterwards', () => {
  assert.equal(nextClosingDate('2026-01-31', 31), '2026-02-28');
  assert.equal(nextClosingDate('2026-02-28', 31), '2026-03-31');
  assert.equal(nextClosingDate('2028-01-31', 30), '2028-02-29');
  assert.equal(nextClosingDate('2026-12-10', 10), '2027-01-10');
  assert.equal(dueDateAfter('2026-02-28', 20), '2026-03-20');
});

test('nothing is overdue before a due date that falls after the next closing', () => {
  // Closes on the 28th and is due on the 31st: February's statement is due on 31 March.
  const card = annexCard({
    terms: { ...annexCard().terms, statementDay: 28, paymentDueDay: 31 },
    statement: { closingDate: '2027-02-28', principal: 12_000, charges: 0, overduePrincipal: 0 },
  });
  const before = cardStatus(card, '2027-03-29').statement;
  assert.deepEqual(
    [before.closingDate, before.isOverdue, before.overduePrincipal, before.minimumPayment],
    ['2027-03-28', false, 0, 1_000],
  );
  assert.equal(cardStatus(card, '2027-04-01').statement.isOverdue, true);

  // Principal that was already overdue stays so until it is paid.
  const late = { ...card, statement: { ...card.statement, overduePrincipal: 500 } };
  assert.equal(cardStatus(late, '2027-03-29').statement.overduePrincipal, 500);
});

test('the due date is the first due day strictly after the closing date', () => {
  assert.equal(dueDateAfter('2026-04-10', 25), '2026-04-25');
  assert.equal(dueDateAfter('2026-04-10', 10), '2026-05-10');
  assert.equal(dueDateAfter('2026-12-20', 5), '2027-01-05');
});

test('a payment on the closing day reduces the previous statement', () => {
  const card = annexCard({
    terms: { ...annexCard().terms, statementDay: 10, paymentDueDay: 5 },
    statement: { closingDate: '2026-04-10', principal: 1_000, charges: 0, overduePrincipal: 0 },
    activity: [payment('2026-05-10', 400)],
  });
  const onTheDay = cardStatus(card, '2026-05-10');
  assert.equal(onTheDay.statement.closingDate, '2026-04-10', 'still in force on the closing day');
  assert.equal(onTheDay.statement.paid, 400);
  assert.equal(onTheDay.statement.remaining.total, 600);

  const nextDay = cardStatus(card, '2026-05-11');
  assert.equal(nextDay.statement.closingDate, '2026-05-10');
  assert.equal(nextDay.statement.principal, 600);
  assert.equal(nextDay.statement.paid, 0, 'not counted again on the new statement');
});

test('a due day that falls after the next closing keeps interest avoidable until it passes', () => {
  // Closes 28 Feb; "31" is not after it in February, so it is due 31 March,
  // three days after the next closing.
  const card = annexCard({
    terms: { ...annexCard().terms, statementDay: 28, paymentDueDay: 31 },
    statement: { closingDate: '2026-02-28', principal: 1_200, charges: 0, overduePrincipal: 0 },
    activity: [payment('2026-03-30', 1_200)],
  });
  assert.equal(cardStatus(card, '2026-03-29').statement.interestAndFees, 0);
  assert.equal(cardStatus(card, '2026-04-02').statement.interestAndFees, 0, 'paid by the due date');
  assert.equal(
    cardStatus({ ...card, activity: [] }, '2026-04-02').statement.interestAndFees,
    84,
    'unpaid: a full month at 7%',
  );
});

// ---------------------------------------------------------------------------
// Interest and fees
// ---------------------------------------------------------------------------

test('partial payment: the fees never earn interest', () => {
  const card = annexCard({ activity: [payment('2013-04-15', 25_000)] });
  assert.equal(cardStatus(card, '2013-05-01').statement.interestAndFees, 2_678.67);
});

test('paid in full on the due date: no interest. One day later: interest', () => {
  const paidOn = (date: string) =>
    cardStatus(annexCard({ activity: [payment(date, 53_000)] }), '2013-05-01').statement;
  assert.equal(paidOn('2013-04-20').interestAndFees, 0);
  assert.ok(paidOn('2013-04-21').interestAndFees > 0);
});

test('the late fee stops on the day of the payment', () => {
  const card = annexCard({ statement: CLOSED_APRIL, activity: [payment('2013-05-25', 10_928.67)] });
  // 7,750 × 5 days × 60% ÷ 360
  assert.equal(cardStatus(card, '2013-05-31').expectedCharges.lateFee, 64.58);
});

test('fixed fees are charged once per cycle, and a card without fees charges none', () => {
  const activity = [purchase('2013-05-11', 10_000)];
  const fixed = annexCard({
    statement: CLOSED_APRIL,
    activity,
    terms: {
      ...annexCard().terms,
      lateFee: { type: 'fixed', value: 500 },
      overLimitFee: { type: 'fixed', value: 750 },
    },
  });
  const charges = cardStatus(fixed, '2013-05-31').expectedCharges;
  assert.equal(charges.lateFee, 500);
  assert.equal(charges.overLimitFee, 750);

  const none = annexCard({
    statement: CLOSED_APRIL,
    activity,
    terms: { ...annexCard().terms, lateFee: undefined, overLimitFee: undefined },
  });
  assert.equal(cardStatus(none, '2013-05-31').expectedCharges.total, 6_510);
});

test('over the limit: the excess and the payment that clears it, charges first', () => {
  const card = annexCard({ statement: CLOSED_APRIL, activity: [purchase('2013-05-11', 10_000)] });
  const { overLimit, availableCredit } = cardStatus(card, '2013-05-12');
  assert.equal(overLimit.excess, 3_000);
  assert.equal(overLimit.paymentToLimit, 6_178.67);
  assert.equal(availableCredit, 0);

  const paid = { ...card, activity: [...card.activity, payment('2013-05-12', 6_178.67)] };
  assert.equal(cardStatus(paid, '2013-05-12').overLimit.excess, 0);
});

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

const CLOSED_MAY: CardStatement = {
  closingDate: '2013-05-31',
  principal: 103_000,
  charges: 9_946.25,
  overduePrincipal: 7_750,
};

test('preview: most of a small payment is interest', () => {
  const preview = previewPayment(annexCard({ statement: CLOSED_MAY }), 12_000, '2013-06-10');
  assert.equal(preview.toInterestAndFees, 9_946.25);
  assert.equal(preview.toPrincipal, 2_053.75);
  assert.equal(preview.excess, 0);
  assert.equal(preview.remainingStatement, 100_946.25);
  assert.equal(preview.coversMinimum, false);
  assert.ok(preview.expectedCharges.interest > 0);
});

test('preview: paying everything avoids interest, and the excess is a credit', () => {
  const card = annexCard({ statement: { ...CLOSED_MARCH } });
  const preview = previewPayment(card, 53_100, '2013-04-10');
  assert.equal(preview.toInterestAndFees, 3_000);
  assert.equal(preview.toPrincipal, 50_000);
  assert.equal(preview.excess, 100);
  assert.equal(preview.remainingBalance, -100);
  assert.equal(preview.coversMinimum, true);
  assert.equal(preview.expectedCharges.total, 0);
});

test('preview counts what was already paid toward the minimum', () => {
  const card = annexCard({ activity: [payment('2013-04-05', 7_000)] });
  assert.equal(previewPayment(card, 166.66, '2013-04-06').coversMinimum, false);
  assert.equal(previewPayment(card, 166.67, '2013-04-06').coversMinimum, true);
});

test('a payment beyond the statement pays new purchases, then becomes a credit that carries over', () => {
  const card = annexCard({
    activity: [purchase('2013-04-02', 200), payment('2013-04-10', 53_500)],
  });
  const april = cardStatus(card, '2013-04-10');
  assert.equal(april.balance.total, -300);
  assert.equal(april.statement.remaining.total, 0);

  const may = cardStatus(
    { ...card, activity: [...card.activity, purchase('2013-05-05', 1_000)] },
    '2013-05-05',
  );
  assert.equal(may.statement.fullAmount, 0);
  assert.equal(may.balance.total, 700);
});

test('a purchase after a clear statement is balance, not amount due', () => {
  const card = annexCard({
    statement: { closingDate: '2013-03-31', principal: 0, charges: 0, overduePrincipal: 0 },
    activity: [purchase('2013-04-02', 200)],
  });
  const status = cardStatus(card, '2013-04-02');
  assert.equal(status.balance.total, 200);
  assert.equal(status.statement.remaining.total, 0);
  assert.equal(status.statement.minimumPayment, 0);
  assert.equal(status.expectedCharges.total, 0);
});

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

test('a zero-interest plan bills equal principal and no interest', () => {
  const plan = { amount: 12_000, annualRate: 0, payments: 12, paymentsBilled: 0 };
  assert.deepEqual(loanInstalments(plan), Array(12).fill({ principal: 1_000, interest: 0 }));

  const card = annexCard({
    statement: { closingDate: '2013-03-31', principal: 0, charges: 0, overduePrincipal: 0 },
    loans: [plan],
  });
  const before = cardStatus(card, '2013-04-30');
  assert.equal(before.availableCredit, 100_000, 'an unbilled plan uses no credit limit');

  const { statement, availableCredit } = cardStatus(card, '2013-05-01');
  assert.equal(statement.principal, 1_000);
  assert.equal(statement.interestAndFees, 0);
  assert.equal(statement.minimumPayment, 1_000, 'the instalment is due in full');
  assert.equal(availableCredit, 99_000);

  const nearlyDone = { ...card, loans: [{ ...plan, paymentsBilled: 11 }] };
  assert.equal(cardStatus(nearlyDone, '2013-07-01').loans[0].nextInstalment, null);
  assert.equal(cardStatus(nearlyDone, '2013-07-01').statement.principal, 1_000, 'billed once more only');
});

test('a loan with interest has equal instalments that repay it exactly', () => {
  const loan = { amount: 10_000, annualRate: 24, payments: 12, paymentsBilled: 0 };
  const instalments = loanInstalments(loan);
  assert.equal(instalments.length, 12);
  assert.deepEqual(instalments[0], { principal: 745.6, interest: 200 });
  const repaid = instalments.reduce((sum, i) => sum + i.principal, 0);
  assert.equal(Math.round(repaid * 100), 1_000_000);
  for (const i of instalments.slice(0, -1)) {
    assert.equal(Math.round((i.principal + i.interest) * 100), 94_560);
  }
});

test('the minimum holds the instalment in full plus a share of the rest', () => {
  const statement = { closingDate: '2013-03-31', principal: 13_000, charges: 50, overduePrincipal: 0 };
  assert.equal(minimumPayment(statement, 1_000, 1 / 12), 2_050);
});

test('an entered statement already contains the last billed instalment', () => {
  const card = annexCard({
    statement: { closingDate: '2013-03-31', principal: 13_000, charges: 0, overduePrincipal: 0 },
    loans: [{ amount: 12_000, annualRate: 0, payments: 12, paymentsBilled: 3 }],
  });
  const status = cardStatus(card, '2013-04-01');
  assert.equal(status.statement.minimumPayment, 2_000);
  assert.deepEqual(status.loans, [
    { paymentsBilled: 3, outstanding: 9_000, nextInstalment: { principal: 1_000, interest: 0 } },
  ]);
});
