/**
 * The wallet the evaluation questions are about. Small and regular, so the expected
 * figures in `questions.ts` can be worked out by hand.
 */
import mongoose from 'mongoose';

/** 11:00 in Santo Domingo, on a Monday in the middle of the month. */
export const EVAL_NOW = new Date('2026-06-15T15:00:00.000Z');

type Row = [day: string, merchant: string, amount: number, category: string];

const MONTHLY: Row[] = ['03', '04', '05', '06'].flatMap((month): Row[] => [
  [`2026-${month}-02`, 'Alquiler', 25_000, 'housing'],
  [`2026-${month}-05`, 'Netflix', 800, 'subscriptions'],
]);
const VARIABLE: Row[] = [
  ['2026-03-03', 'Bravo', 5_000, 'groceries'],
  ['2026-03-17', 'Bravo', 5_000, 'groceries'],
  ['2026-04-03', 'Bravo', 5_000, 'groceries'],
  ['2026-04-17', 'Bravo', 5_000, 'groceries'],
  ['2026-05-03', 'Bravo', 4_000, 'groceries'],
  ['2026-05-17', 'Bravo', 6_000, 'groceries'],
  ['2026-05-10', 'La Cassina', 1_200, 'food'],
  ...['04', '08', '12', '20', '25'].map((day): Row => [`2026-05-${day}`, 'Uber', 300, 'transport']),
  ...Array.from({ length: 30 }, (_, i): Row => [`2026-05-${String(i + 1).padStart(2, '0')}`, 'Cafe Uno', 100, 'food']),
  ['2026-06-03', 'Bravo', 5_000, 'groceries'],
  ['2026-06-12', 'Bravo', 7_500, 'groceries'],
  ['2026-06-06', 'La Cassina', 1_800, 'food'],
  ['2026-06-13', 'La Cassina', 2_200, 'food'],
  ...['04', '08', '12', '14'].map((day): Row => [`2026-06-${day}`, 'Uber', 400, 'transport']),
];

/** Fills an empty database and returns the owner's id. */
export async function seedEvalWallet(): Promise<string> {
  const owner = new mongoose.Types.ObjectId();
  const userId = String(owner);
  const at = (day: string, hour: string) => new Date(`${day}T${hour}:00:00.000Z`);
  const transaction = ([day, merchant, amount, category]: Row, i: number, transactionType = 'debit') => ({
    userId,
    emailId: `eval-${transactionType}-${i}`,
    transactionDate: at(day, '16'),
    merchant,
    amount,
    currency: 'DOP',
    category,
    transactionType,
    source: 'manual',
    bankName: '',
    confidence: 1,
    isFixedExpense: ['Alquiler', 'Netflix'].includes(merchant),
    isRecurrent: false,
    processedAt: EVAL_NOW,
    createdAt: EVAL_NOW,
    updatedAt: EVAL_NOW,
  });
  const salaries = ['03', '04', '05', '06'].map((month): Row => [`2026-${month}-01`, 'Empresa', 80_000, 'income']);
  const insert = (collection: string, documents: object[]) =>
    mongoose.connection.collection(collection).insertMany(documents);

  await insert('users', [{ _id: owner, email: 'eval@example.com', language: 'es', createdAt: EVAL_NOW }]);
  await insert('tenants', [
    { primaryUserId: owner, type: 'individual', currency: 'DOP', timezone: 'America/Santo_Domingo', createdAt: EVAL_NOW },
  ]);
  await insert('transactions', [
    ...[...MONTHLY, ...VARIABLE].map((row, i) => transaction(row, i)),
    ...salaries.map((row, i) => transaction(row, i, 'credit')),
  ]);
  await insert('budgets', [{ userId, year: 2026, month: 6, totalBudget: 60_000, categories: [], createdAt: EVAL_NOW }]);
  await insert('credit_cards', [
    {
      userId,
      name: 'Visa Popular',
      network: 'visa',
      lastFour: '4242',
      creditLimit: 100_000,
      annualInterestRate: 60,
      statementDay: 5,
      paymentDueDay: 25,
      minimumPaymentShare: 1 / 36,
      statement: { closingDate: '2026-06-05', principal: 20_000, interestAndFees: 0, overduePrincipal: 0 },
      loans: [],
      createdAt: at('2026-06-06', '12'),
      updatedAt: at('2026-06-06', '12'),
    },
  ]);
  return userId;
}
