/**
 * Reading numbers in texts (openspec transaction-pipeline, "Results are checked
 * against the email"; transaction-analysis, "Figures in the text are checked").
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/shared/__tests__/figures.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currencyOf, figuresIn, hasAmount, isUsDollarSign, mentionsAmount, unsuppliedDates, unsuppliedFigures } from '../figures';

test('an amount is recognized by its currency, its notation or the word before it', () => {
  const withAmount = [
    'Compra por RD$ 1,250.50 en Bravo', 'US$15 at Netflix', 'Cargo de 350 pesos', 'You spent $5',
    'Consumo 1.250,50', 'Monto: 350', '20 EUR', 'Total 1,000', 'paid 12.99 today',
    'INR 500 debited', '₹500', 'CAD 45 at Tim Hortons', 'CHF 45', 'Compra aprobada por 1500 en Jumbo', 'RD$: 500',
    'Monto de la transacción: 500', 'Consumo de 2 mil pesos',
  ];
  for (const text of withAmount) assert.ok(hasAmount(text), text);
});

test('codes, dates, times, cards and percentages are not amounts', () => {
  const without = [
    'Your code is 482913', 'Código 1234 válido por 10 minutos', '27/12/2026 10:30', '2026-12-27',
    'card ending 4242', 'Tarjeta ****1234', 'Call 809-555-1234', 'Get 10.50% cashback', 'Order A1250', '',
    'Compra segura: tu código 482913 es válido por 10 minutos', 'Pago pendiente antes del 27 de diciembre de 2026',
  ];
  for (const text of without) assert.ok(!hasAmount(text), text);
});

test('an amount matches in any notation', () => {
  const same = ['1,250.50', '1.250,50', 'RD$1250.50', '1250.5'];
  for (const text of same) assert.ok(mentionsAmount(`Compra de ${text} aprobada`, 1250.5), text);
  assert.ok(mentionsAmount('Compra de 1,500', 1500));
  assert.ok(mentionsAmount('Compra de 1.500', 1500));
  assert.ok(mentionsAmount('Gasté 2 mil pesos en gasolina', 2000));
  assert.ok(mentionsAmount('I spent 1.5k on rent', 1500));
  assert.ok(!mentionsAmount('Compra de RD$150', 1500));
  assert.ok(!mentionsAmount('Compra de RD$1,500.50', 150));
});

const FACTS = { expenses: 24333.33, percentUsed: 66.7, days: 5, note: 'Ayer gastaste RD$950', net: -500 };

test('a text may use the supplied figures, rounded to whole units or not', () => {
  const fine = [
    'You spent 24,333.33 so far.', 'You spent about $24,333.', 'Gastaste RD$24.333,33 (66.7%).', 'Around 67% used.',
    'RD$950 yesterday', 'Your net is -$500', 'With 5 days left in 2026, 3 purchases on Dec 27.',
  ];
  for (const text of fine) assert.deepEqual(unsuppliedFigures(text, FACTS), [], text);
});

test('an amount or percentage that was not supplied is found', () => {
  assert.deepEqual(unsuppliedFigures('You spent $24,000.', FACTS), ['24,000']);
  assert.deepEqual(unsuppliedFigures('Up 20% to 950.', FACTS), ['20']);
  assert.deepEqual(unsuppliedFigures('You could save 1500 pesos', FACTS), ['1500']);
  assert.deepEqual(unsuppliedFigures('Spending reached 4000', FACTS), ['4000']);
});

const ROWS = {
  period: { startDate: '2026-12-01', endDate: '2026-12-27' },
  rows: Array.from({ length: 20 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, merchant: 'Shop 24', amount: 800 + i })),
  count: 20,
  spent: 43912,
};

test('a day, a count or a digit in a name does not support an amount or a percentage', () => {
  assert.deepEqual(unsuppliedFigures('That is 15% more than last month', ROWS), ['15']);
  assert.deepEqual(unsuppliedFigures('You spent RD$12 on fees and $24 more', ROWS), ['12', '24']);
  assert.deepEqual(unsuppliedFigures('You spent $20', ROWS), ['20']);
});

test('a figure rounded in words is the supplied one', () => {
  for (const text of ['Gastaste RD$43.9 mil', 'You spent $44k', 'Gastaste 43,912 pesos in 20 purchases']) {
    assert.deepEqual(unsuppliedFigures(text, ROWS), [], text);
  }
  assert.deepEqual(unsuppliedFigures('Gastaste RD$45 mil', ROWS), ['45 mil']);
});

test('a date that was not supplied is found, in numbers or in words', () => {
  const fine = ['Between December 1 and 2026-12-27', 'El 5 de diciembre de 2026', 'On Dec 20th you spent $800', 'In December, 3 purchases'];
  for (const text of fine) assert.deepEqual(unsuppliedDates(text, ROWS), [], text);
  assert.deepEqual(unsuppliedDates('Your card is due 2027-03-09', ROWS), ['2027-03-09']);
  assert.deepEqual(unsuppliedDates('Vence el 9 de marzo', ROWS), ['03-09']);
  assert.deepEqual(unsuppliedDates('It is due December 5, 2027', ROWS), ['2027-12-05']);
});

test('the currency written beside an amount is known, and a dollar wallet keeps its own', () => {
  assert.equal(currencyOf('Gasté US$50 en Amazon', 50, 'DOP'), 'USD');
  assert.equal(currencyOf('Gasté 50 dólares', 50, 'DOP'), 'USD');
  assert.equal(currencyOf('I spent 50 dollars', 50, 'CAD'), undefined);
  assert.equal(currencyOf('Pagué 20 euros y 300 pesos', 20, 'DOP'), 'EUR');
  assert.equal(currencyOf('Pagué 20 euros y 300 pesos', 300, 'DOP'), undefined);
  assert.equal(currencyOf('Spent CHF 45', 45, 'USD'), 'CHF');
  assert.equal(currencyOf('Gasté 1,250.50 en Bravo ayer', 1250.5, 'DOP'), undefined);
});

test('a dollar sign alone means US dollars only in English and without pesos', () => {
  assert.ok(isUsDollarSign('Your card 9931 was charged $18.40 at UBER TRIP', 18.4, 'DOP'));
  assert.ok(!isUsDollarSign('Your card was charged RD$18.40 at UBER TRIP', 18.4, 'DOP'));
  assert.ok(!isUsDollarSign('Your card was charged $1,200. Balance: 5,000 DOP', 1200, 'DOP'));
  assert.ok(!isUsDollarSign('Consumo de $1,250.50 en Bravo', 1250.5, 'DOP'));
  assert.ok(!isUsDollarSign('Your card was charged $18.40', 18.4, 'CAD'), 'the wallet’s own dollars');
  assert.ok(!isUsDollarSign('You paid $5 of 18.40', 18.4, 'DOP'), 'the sign of another amount');
});

test('thousands apart with a space that does not break the line are one number', () => {
  const facts = { sum: 43_900, average: 5_312.5, count: 40 };
  for (const text of ['You spent 43\u202f900\u202fDOP.', 'Gastaste 43\u00a0900 DOP.', 'Promedio: 5\u202f312,5\u202fDOP.', 'RD$5\u2009312.50']) {
    assert.deepEqual(unsuppliedFigures(text, facts), [], JSON.stringify(text));
  }
  assert.equal(unsuppliedFigures('You spent 44\u202f900\u202fDOP.', facts).length, 1, 'a wrong one is still found');
  assert.deepEqual(figuresIn('1\u202f250\u202f000,75 DOP').map(({ values }) => values), [[1_250_000.75]]);
  assert.deepEqual(figuresIn('June\u202f15 and 2026\u202f400').map(({ values }) => values[0]), [15, 2026, 400]);
  assert.deepEqual(figuresIn('12 400').map(({ values }) => values[0]), [12, 400], 'a plain space can part two numbers');
});
