import { z } from 'zod';
import type { FoundTransaction, TransactionFilter, TransactionQueries, Wallet } from '../../queries/transaction-queries';
import { defineTool, type Tool } from './define-tool';
import { basisOf, basisSchema, filterFields, orNothing } from './filters';

const DEFAULT_ROWS = 10;
const MAX_SHOWN = 20;
const SORTS = ['date', '-date', 'amount', '-amount'] as const;

const row = z.strictObject({
  date: z.string(),
  /** Only when it was stated. */
  time: z.string().optional(),
  merchant: z.string(),
  amount: z.number(),
  /** Only when it is not the one of the basis. */
  currency: z.string().optional(),
  category: z.string(),
  subcategory: z.string().optional(),
  type: z.string(),
  paidWith: z.literal('card').optional(),
  source: z.string(),
  note: z.string().optional(),
  bank: z.string().optional(),
  accountLastFour: z.string().optional(),
  isFixed: z.literal(true).optional(),
  isRecurrent: z.literal(true).optional(),
  needsReview: z.literal(true).optional(),
});

const money = { income: z.number().optional(), expenses: z.number().optional(), cardPayments: z.number().optional() };

export const findOutput = z.strictObject({
  basis: basisSchema,
  noData: z.literal(true).optional(),
  transactionCount: z.number(),
  /** Apart, because they are in none of the other figures. */
  cardPaymentCount: z.number().optional(),
  totals: z.strictObject(money).optional(),
  otherCurrencies: z.array(z.strictObject({ currency: z.string(), ...money })).optional(),
  notComparedCount: z.number().optional(),
  sort: z.enum(SORTS).optional(),
  position: z.number().optional(),
  orderIsExact: z.literal(false).optional(),
  transactions: z.array(row).optional(),
  leftOut: z.number().optional(),
});

export const findTransactions = (queries: TransactionQueries): Tool =>
  defineTool({
    name: 'find_transactions',
    description: 'Particular transactions, latest first, or the one at a position',
    input: z.strictObject({
      ...filterFields,
      sort: z.enum(SORTS).describe('date: oldest first. -amount: largest first').optional(),
      position: z.number().int().min(1).max(1_000_000).describe('Only the nth, from 1. Of a day: sort date').optional(),
      limit: z.number().int().min(1).optional(),
    }),
    output: findOutput,
    async run({ wallet }, { sort = '-date', position, limit = DEFAULT_ROWS, ...filter }) {
      const page = position ? { sort, offset: position - 1, limit: 1 } : { sort, offset: 0, limit: Math.min(limit, MAX_SHOWN) };
      const [found, amounts] = await Promise.all([queries.find(wallet, filter, page), totalsOf(queries, wallet, filter)]);
      const basis = basisOf(wallet, filter);
      const counts = {
        transactionCount: found.total,
        cardPaymentCount: orNothing(found.cardPayments),
        notComparedCount: orNothing(found.notCompared),
      };
      if (found.total === 0) return { basis, noData: true as const, ...counts };
      return {
        basis,
        ...counts,
        ...amounts,
        sort,
        position,
        ...(!found.isOrderExact && { orderIsExact: false as const }),
        transactions: found.rows.map((transaction) => shown(transaction, basis.currency)),
        ...(!position && { leftOut: orNothing(found.total - found.rows.length) }),
      };
    },
  });

/** Of every match, so that nobody adds the rows. */
async function totalsOf(queries: TransactionQueries, wallet: Wallet, filter: TransactionFilter) {
  const fields = { income: 'income', expense: 'expenses', card_payment: 'cardPayments' } as const;
  const types = filter.type ? [filter.type] : (['income', 'expense'] as const);
  const summaries = await Promise.all(
    types.map(async (type) => ({
      field: fields[type],
      ...(await queries.summarize(wallet, { ...filter, type }, { groupBy: [], sort: 'group', limit: 1 })),
    })),
  );
  const totals = Object.fromEntries(summaries.flatMap(({ field, total }) => (total.sum === null ? [] : [[field, total.sum]])));
  const others = new Map<string, Record<string, number>>();
  for (const { field, otherCurrencies } of summaries) {
    for (const { currency, sum } of otherCurrencies) others.set(currency, { ...others.get(currency), [field]: sum ?? 0 });
  }
  return { totals: orNothing(totals), otherCurrencies: orNothing([...others].map(([currency, sums]) => ({ currency, ...sums }))) };
}

/** Field by field: one that is added to a transaction stays private until it is added here. */
function shown(transaction: FoundTransaction, currency: string): z.input<typeof row> {
  return {
    date: transaction.day,
    time: transaction.time ?? undefined,
    merchant: transaction.merchant,
    amount: transaction.amount,
    currency: transaction.currency === currency ? undefined : transaction.currency,
    category: transaction.category,
    subcategory: transaction.subcategory ?? undefined,
    type: transaction.type,
    paidWith: transaction.paidWith === 'card' ? 'card' : undefined,
    source: transaction.source,
    note: transaction.note ?? undefined,
    bank: transaction.bank ?? undefined,
    accountLastFour: transaction.accountLastFour ?? undefined,
    isFixed: transaction.isFixed || undefined,
    isRecurrent: transaction.isRecurrent || undefined,
    needsReview: transaction.needsReview || undefined,
  };
}
