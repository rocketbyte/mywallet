/** Twenty questions about the wallet in `wallet.ts`, in English and Spanish. */

export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}

export interface Question {
  id: string;
  message: string;
  history?: Turn[];
  /** Figures the answer must have, and that a tool must have returned. */
  figures?: number[];
  /** Fields of the transaction the assistant must propose. Without it, it must propose none. */
  proposal?: Record<string, unknown>;
  /** What a good model does, for runs without one. */
  recorded: { calls: { name: string; arguments: Record<string, unknown> }[]; answer: string };
}

const long = (text: string) => `${text} `.repeat(6).trim();

const HISTORY_EN: Turn[] = Array.from({ length: 6 }, (): Turn[] => [
  { role: 'user', content: 'Can you explain how my monthly spending is organized and what each category means?' },
  { role: 'assistant', content: long('Your expenses are grouped by category, so that housing, food and transport can be followed apart.') },
]).flat();
const HISTORY_ES: Turn[] = Array.from({ length: 6 }, (): Turn[] => [
  { role: 'user', content: '¿Me explicas cómo se organizan mis gastos del mes y qué significa cada categoría?' },
  { role: 'assistant', content: long('Tus gastos se agrupan por categoría, para seguir por separado la vivienda, la comida y el transporte.') },
]).flat();

const insights = (startDate?: string, endDate?: string) => ({
  name: 'get_insights',
  arguments: startDate ? { startDate, endDate } : {},
});
const search = (args: Record<string, unknown>) => ({ name: 'query_transactions', arguments: args });

export const QUESTIONS: Question[] = [
  {
    id: 'spent-this-month',
    message: 'How much did I spend this month?',
    figures: [43_900],
    recorded: { calls: [insights()], answer: 'You have spent RD$43,900 so far this month.' },
  },
  {
    id: 'spent-last-month',
    message: '¿Cuánto gasté el mes pasado?',
    figures: [41_500],
    recorded: { calls: [insights('2026-05-01', '2026-05-31')], answer: 'En mayo gastaste RD$41,500.' },
  },
  {
    id: 'compare-months',
    message: 'Did I spend more than last month?',
    figures: [43_900, 33_400],
    recorded: {
      calls: [insights()],
      answer: 'Yes. You have spent RD$43,900, against RD$33,400 in the same days of last month.',
    },
  },
  {
    id: 'top-category',
    message: '¿En qué categoría gasto más este mes?',
    figures: [25_000],
    recorded: { calls: [insights()], answer: 'En vivienda, con RD$25,000.' },
  },
  {
    id: 'merchant-in-may',
    message: 'How much did I spend on Uber in May?',
    figures: [1_500],
    recorded: {
      calls: [search({ merchantContains: 'Uber', startDate: '2026-05-01', endDate: '2026-05-31', limit: 1 })],
      answer: 'You spent RD$1,500 on Uber in May.',
    },
  },
  {
    id: 'merchant-this-month',
    message: '¿Cuánto llevo gastado en el Bravo este mes?',
    figures: [12_500],
    recorded: {
      calls: [search({ merchantContains: 'Bravo', startDate: '2026-06-01', endDate: '2026-06-15', limit: 1 })],
      answer: 'Llevas RD$12,500 en Bravo este mes.',
    },
  },
  {
    id: 'budget-used',
    message: 'How much of my budget have I used?',
    figures: [43_900, 60_000],
    recorded: {
      calls: [{ name: 'get_budget', arguments: {} }],
      answer: 'You have used RD$43,900 of your RD$60,000 budget.',
    },
  },
  {
    id: 'safe-per-day',
    message: '¿Cuánto puedo gastar por día hasta fin de mes?',
    // (80,000 income − 43,900 spent) ÷ 16 days, today included.
    figures: [2_256.25],
    recorded: { calls: [insights()], answer: 'Puedes gastar unos RD$2,256.25 por día.' },
  },
  {
    id: 'yesterday',
    message: 'What did I spend yesterday?',
    figures: [400],
    recorded: {
      calls: [search({ startDate: '2026-06-14', endDate: '2026-06-14' })],
      answer: 'Yesterday you spent RD$400 on Uber.',
    },
  },
  {
    id: 'latest',
    message: '¿Cuáles fueron mis últimas 5 transacciones?',
    figures: [400, 2_200, 7_500, 1_800],
    history: [{ role: 'user', content: 'Hola' }, { role: 'assistant', content: 'Hola, ¿en qué te ayudo?' }],
    recorded: {
      calls: [search({ limit: 6 })],
      answer: 'Uber RD$400, La Cassina RD$2,200, Bravo RD$7,500, Uber RD$400, Uber RD$400 y antes La Cassina RD$1,800.',
    },
  },
  {
    id: 'card-debt',
    message: 'How much do I owe on my credit card, and when is it due?',
    figures: [20_000],
    recorded: {
      calls: [{ name: 'get_credit_cards', arguments: {} }],
      answer: 'You owe RD$20,000 on your Visa Popular, due on June 25.',
    },
  },
  {
    id: 'report-expense',
    message: 'Gasté 1,250.50 en Bravo ayer',
    proposal: { amount: 1_250.5, merchant: 'Bravo', transactionType: 'debit', category: 'groceries', transactionDate: '2026-06-14' },
    recorded: {
      calls: [
        {
          name: 'propose_transaction',
          arguments: { type: 'expense', amount: 1250.5, merchant: 'Bravo', category: 'groceries', date: '2026-06-14' },
        },
      ],
      answer: 'Preparé el gasto de RD$1,250.50 en Bravo. Confírmalo para guardarlo.',
    },
  },
  {
    id: 'report-income',
    message: 'I received 5,000 from Acme for freelance work today',
    proposal: { amount: 5_000, merchant: 'Acme', transactionType: 'credit', category: 'income', transactionDate: '2026-06-15' },
    recorded: {
      calls: [
        {
          name: 'propose_transaction',
          arguments: { type: 'income', amount: 5000, merchant: 'Acme', category: 'income', date: '2026-06-15' },
        },
      ],
      answer: 'I prepared the income of RD$5,000 from Acme. Confirm it to save it.',
    },
  },
  {
    id: 'last-30-days',
    message: 'How much did I spend in the last 30 days?',
    figures: [51_900],
    recorded: {
      calls: [insights('2026-05-17', '2026-06-15')],
      answer: 'You spent RD$51,900 in the last 30 days.',
    },
  },
  {
    id: 'savings',
    message: '¿Cuánto estoy ahorrando este mes?',
    figures: [36_100, 45.1],
    recorded: { calls: [insights()], answer: 'Llevas RD$36,100 a favor, un 45.1% de tus ingresos.' },
  },
  {
    id: 'follow-up-groceries',
    message: 'And how much was groceries this month?',
    history: HISTORY_EN,
    figures: [12_500],
    recorded: { calls: [insights()], answer: 'Groceries add up to RD$12,500 this month.' },
  },
  {
    id: 'follow-up-transport',
    message: '¿Y cuánto fue transporte este mes?',
    history: HISTORY_ES,
    figures: [1_600],
    recorded: { calls: [insights()], answer: 'En transporte van RD$1,600 este mes.' },
  },
  {
    id: 'no-data',
    message: 'How much did I spend in January?',
    figures: [],
    recorded: {
      calls: [insights('2026-01-01', '2026-01-31')],
      answer: 'There are no transactions in January.',
    },
  },
  {
    id: 'fixed-costs',
    message: '¿Qué pagos fijos tengo cada mes?',
    figures: [25_000, 800],
    recorded: { calls: [insights()], answer: 'Alquiler, RD$25,000, y Netflix, RD$800.' },
  },
  {
    id: 'forecast',
    message: 'How much will I have spent by the end of the month?',
    // 43,900 + 15 days at the mean of 1,206.67 a day (this month) and 388.04 (the last three).
    figures: [55_860.33],
    recorded: { calls: [insights()], answer: 'At this pace you will have spent about RD$55,860.' },
  },
];
