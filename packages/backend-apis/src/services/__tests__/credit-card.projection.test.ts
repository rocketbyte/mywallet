/**
 * Unit tests for the projection of a card's next months. Cards A, B and C are the worked
 * examples of the add-monthly-expenses-view design.md.
 *
 * Run with:
 *   npx tsx --test packages/backend-apis/src/services/__tests__/credit-card.projection.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { round2 } from '../../../../temporal-workflows/src/shared/money';
import { cardStatus, rollForward } from '../credit-card.calculator';
import type { CardInput } from '../credit-card.cycle';
import { PAYMENT_CHOICES, projectCard, type PaymentChoice } from '../credit-card.projection';
import { payment, purchase } from './support/annex-card';

const TODAY = '2026-12-27';

const card = (over: Partial<CardInput> = {}, terms: Partial<CardInput['terms']> = {}): CardInput => ({
  terms: { creditLimit: 50_000, annualInterestRate: 60, statementDay: 20, paymentDueDay: 12, minimumPaymentShare: 1 / 12, ...terms },
  statement: { closingDate: '2026-12-20', principal: 18_000, charges: 420, overduePrincipal: 0 },
  loans: [],
  activity: [],
  ...over,
});

const A = card();
const B = card(
  { activity: [purchase('2026-12-23', 6_580)], loans: [{ amount: 12_000, annualRate: 24, payments: 12, paymentsBilled: 3 }] },
  { lateFee: { type: 'fixed', value: 500 } },
);
const C = card(
  { statement: { closingDate: '2026-11-28', principal: 10_000, charges: 0, overduePrincipal: 0 } },
  { statementDay: 28, paymentDueDay: 31 }, // The 30th in November.
);

/** Interest, late fees, loan interest, paid, owed at the end, and all that the first closing charges. */
const EXAMPLES: [string, CardInput, PaymentChoice, number[]][] = [
  ['A', A, 'full', [0, 0, 0, 18_420, 0, 0]],
  ['A', A, 'minimum', [6_825.6, 0, 0, 18_572.73, 6_672.87, 878.23]],
  ['A', A, 'none', [10_800, 0, 0, 0, 29_220, 900]],
  ['B', B, 'full', [0, 0, 950.63, 35_212.43, 0, 185.24]],
  ['B', B, 'minimum', [9_203.03, 0, 950.63, 35_426.61, 8_988.85, 1_051.08]],
  ['B', B, 'none', [17_599.54, 6_000, 950.63, 0, 58_811.97, 1_585.24]],
  ['C', C, 'full', [466.67, 0, 0, 10_466.67, 0, 466.67]],
  ['C', C, 'minimum', [3_647.9, 0, 0, 9_950.92, 3_696.98, 497.22]],
  ['C', C, 'none', [6_000, 0, 0, 0, 16_000, 500]],
];

for (const [name, input, choice, expected] of EXAMPLES) {
  test(`card ${name}, paying ${choice}, to the cent`, () => {
    const { interest, fees, loanInterest, paid, owedAtEnd, byMonth } = projectCard(input, 12, TODAY)[choice];
    const [first] = byMonth;
    assert.deepEqual(
      [interest, fees, loanInterest, paid, owedAtEnd, round2(first.interest + first.fees + first.loanInterest)],
      expected,
    );
    assert.equal(byMonth.length, 12);
    assert.equal(byMonth[11].owed, owedAtEnd);
  });
}

test('fewer months are the first ones of more', () => {
  const [three, twelve] = [projectCard(B, 3, TODAY), projectCard(B, 12, TODAY)];
  for (const choice of PAYMENT_CHOICES) assert.deepEqual(three[choice].byMonth, twelve[choice].byMonth.slice(0, 3));
  assert.deepEqual(three.none.byMonth.map((m) => m.closingDate), ['2027-01-20', '2027-02-20', '2027-03-20']);
});

test('an overdue statement is paid today, and one due after its closing on the closing day', () => {
  const paidOnDueDay = projectCard(C, 1, '2026-11-30').full;
  assert.deepEqual([paidOnDueDay.interest, paidOnDueDay.paid], [0, 10_000]);

  const february = card(
    { statement: { closingDate: '2027-02-28', principal: 1_200, charges: 0, overduePrincipal: 0 } },
    { statementDay: 28, paymentDueDay: 31 },
  );
  const { full } = projectCard(february, 2, '2027-03-05');
  assert.deepEqual([full.interest, full.paid, full.owedAtEnd], [0, 1_200, 0]);
});

test('money in the user’s favour pays first, and never becomes a debt', () => {
  const credit = card({ statement: { closingDate: '2026-12-20', principal: 0, charges: 0, overduePrincipal: 0, credit: 1_000 }, activity: [purchase('2026-12-22', 1_500)] });
  const { none, full } = projectCard(credit, 12, TODAY);
  assert.equal(none.byMonth[0].owed, 500);
  assert.deepEqual([full.paid, full.interest, full.owedAtEnd], [500, 0, 0]);
  const unused = projectCard(card({ ...credit, statement: { ...credit.statement, credit: 2_000 } }), 12, TODAY);
  for (const choice of PAYMENT_CHOICES) assert.deepEqual([unused[choice].paid, unused[choice].owedAtEnd], [0, 0]);
});

test('over the limit, the fee stays while nothing is paid and stops when it is', () => {
  const over = card({ statement: { ...A.statement, principal: 60_000 } }, { overLimitFee: { type: 'fixed', value: 300 } });
  const { none, full } = projectCard(over, 12, TODAY);
  assert.equal(none.fees, 3_600);
  assert.equal(full.fees, 300, 'it was over until the payment');
});

test('charges the bank announced replace the estimate, once', () => {
  const announced = card({ activity: [{ date: '2026-12-27', amount: 950, kind: 'interest' }] });
  const { none } = projectCard(announced, 12, TODAY);
  assert.deepEqual([none.byMonth[0].interest, none.byMonth[1].interest], [950, 900]);
  assert.equal(none.owedAtEnd, 29_270);
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

/** A repeatable generator, so a failure can be looked at again. */
function generator(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const money = (max: number) => round2(next() * max);
  return { int, money, chance: (p: number) => next() < p };
}

function randomCard(seed: number): CardInput {
  const { int, money, chance } = generator(seed);
  const statementDay = int(1, 28);
  const closing = `2026-${chance(0.5) ? '12' : '11'}-${String(chance(0.5) ? statementDay : Math.min(statementDay, 26)).padStart(2, '0')}`;
  const fee = () => (chance(0.4) ? undefined : chance(0.5) ? { type: 'fixed' as const, value: money(600) } : { type: 'rate' as const, value: int(1, 80) });
  const principal = money(60_000);
  const payments = int(1, 24);
  return {
    terms: {
      creditLimit: int(5, 60) * 1_000, annualInterestRate: int(0, 90), statementDay: Number(closing.slice(8)), paymentDueDay: int(1, 31),
      minimumPaymentShare: 1 / int(4, 36), lateFee: fee(), overLimitFee: fee(),
    },
    statement: { closingDate: closing > TODAY ? closing.replace('-12-', '-11-') : closing, principal, charges: money(2_000), overduePrincipal: chance(0.3) ? round2(principal / 10) : 0 },
    loans: chance(0.4) ? [{ amount: money(20_000) + 100, annualRate: int(0, 40), payments, paymentsBilled: int(0, payments) }] : [],
    activity: Array.from({ length: int(0, 6) }, () => {
      const date = `2026-12-${String(int(1, 27)).padStart(2, '0')}`;
      return chance(0.7) ? purchase(date, money(9_000)) : payment(date, money(4_000));
    }),
  };
}

test('over random cards, what was owed plus what is added less what is paid is what is owed', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const input = randomCard(seed);
    const { cycle, cycles, instalmentAt } = rollForward(input, TODAY);
    const start = cycle.charges + cycle.principal + cycle.unbilled;
    const joined = Array.from({ length: 12 }, (_, i) => instalmentAt(cycles + i + 1).principal).reduce((a, b) => a + b, 0);
    const projection = projectCard(input, 12, TODAY);
    for (const choice of PAYMENT_CHOICES) {
      const { interest, fees, loanInterest, paid, owedAtEnd } = projection[choice];
      const expected = start + joined + interest + fees + loanInterest - paid;
      // Below zero it is money in the user's favour, which is not a debt.
      assert.ok(Math.abs(Math.max(0, expected) - owedAtEnd) < 0.01, `card ${seed}, ${choice}: ${expected} is not ${owedAtEnd}`);
    }
  }
});

test('over random cards, the first statement with nothing paid agrees with the card’s page', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const input = randomCard(seed);
    const [first] = projectCard(input, 1, TODAY).none.byMonth;
    const { expectedCharges } = cardStatus(input, TODAY);
    assert.equal(round2(first.interest + first.fees + first.loanInterest), expectedCharges.total, `card ${seed}`);
  }
});

test('over random cards, paying more never adds more interest', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { full, minimum, none } = projectCard(randomCard(seed), 12, TODAY);
    assert.ok(full.interest <= minimum.interest + 0.01 && minimum.interest <= none.interest + 0.01, `card ${seed}`);
  }
});

test('the card given is not changed', () => {
  const before = structuredClone(B);
  projectCard(B, 12, TODAY);
  assert.deepEqual(B, before);
});
