/**
 * The tools as the chat offers them. Each call to the model carries every definition, so
 * they are short. Drafting a transaction is only here: it needs what the user wrote.
 */
import type OpenAI from 'openai';
import { z } from 'zod';
import { currencyOf, payableFigures } from '../../../../temporal-workflows/src/shared/figures';
import { normalizeMerchant } from '../../../../temporal-workflows/src/shared/normalize-merchant';
import { calendarDay } from '../../http/schemas';
import type { ProposedTransaction } from '../../types/chat.types';
import { CreateTransactionSchema } from '../../types/transaction.types';
import { TOOLS } from '../tools';
import { ToolInputError, type Tool, type ToolContext } from '../tools/define-tool';
import { ABOUT } from './answer';

export interface ChatToolContext extends ToolContext {
  /** What the user has written in this conversation. */
  userText: string;
}

type Definition = OpenAI.Chat.Completions.ChatCompletionFunctionTool;
type Executor = (context: ChatToolContext, args: Record<string, unknown>) => unknown;

const define = (name: string, description: string, parameters: object): Definition => ({
  type: 'function',
  function: { name, description, parameters: { ...parameters } },
});

/** Both transaction tools take these. Only the first one lists them; the second says that it does too. */
const RARE_FILTERS = ['text', 'minAmount', 'maxAmount', 'currency', 'source', 'needsReview'];
const ANALYZE = 'analyze_transactions';
const INSIGHTS = 'get_insights';

/** The same tool in fewer tokens. What it accepts does not change. The instructions list the categories. */
function brief({ name, description, inputSchema }: Tool): Definition {
  const properties = Object.entries(inputSchema.properties)
    .filter(([field]) => name !== ANALYZE || !RARE_FILTERS.includes(field))
    .map(([field, property]): [string, object] => [field, field === 'categories' ? { type: 'array', items: { type: 'string' } } : property]);
  const note = name === ANALYZE ? '. Takes every filter of find_transactions' : '';
  return define(name, description + note, {
    ...inputSchema,
    properties: { ...Object.fromEntries(properties), ...(name === INSIGHTS && { about: { type: 'string', enum: ABOUT } }), explain: { type: 'boolean' } },
  });
}

const COMPARISON = /\b(?:comp[aá]r\p{L}*|versus|vs|than)(?!\p{L})|(?<!\p{L})(?:m[aá]s|menos|mayor|menor|igual)(?!\p{L}).*\bque(?!\p{L})/iu;

/**
 * A model can look up one period first and mean to look up the other one next. Its first
 * result alone would not answer, so it goes back to the model. In doubt, one more call.
 */
export function lacksComparison(message: string, name: string, args: Record<string, unknown>): boolean {
  return name === ANALYZE && !args.compareTo && COMPARISON.test(message);
}

export interface ReadCall {
  /** What the tool takes. */
  args: Record<string, unknown>;
  /** The model words the answer, in another call. Otherwise code does. */
  explain: boolean;
  about?: string;
}

/** Parts what is for the tool from what only says how to answer. */
export function readCall(name: string, input: Record<string, unknown>): ReadCall {
  const { explain, ...args } = input;
  const isExplained = explain === true || explain === 'true';
  if (name !== INSIGHTS) return { args, explain: isExplained };
  const { about, ...rest } = args;
  return { args: rest, explain: isExplained, about: typeof about === 'string' ? about : undefined };
}

export const PROPOSE = 'propose_transaction';

const text = { type: 'string' };
const READ_TOOLS = TOOLS.filter(({ readOnly }) => readOnly).map(brief);
const PROPOSE_TOOL = define(PROPOSE, 'Drafts what the user reports, for them to confirm. Not for questions', {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['income', 'expense'] },
    amount: { type: 'number' },
    merchant: text,
    category: text,
    date: text,
    note: text,
  },
  required: ['type', 'amount', 'merchant', 'category', 'date'],
});

/** Only what the user wrote can be proposed, so without an amount there is nothing to propose. */
export function toolsFor(userText: string): Definition[] {
  return payableFigures(userText).length > 0 ? [...READ_TOOLS, PROPOSE_TOOL] : READ_TOOLS;
}

export const TOOL_EXECUTORS: Record<string, Executor> = {
  ...Object.fromEntries(
    TOOLS.map((tool): [string, Executor] => [tool.name, ({ wallet, canSeeBudget }, args) => tool.run({ wallet, canSeeBudget }, args)]),
  ),
  [PROPOSE]: propose,
};

/** Stores nothing: the app saves the draft when the user confirms it. */
function propose({ wallet, userText }: ChatToolContext, args: Record<string, unknown>): ProposedTransaction {
  const { type, date, amount, merchant, category, note } = args;
  const draft = parse(ProposalSchema, {
    transactionDate: date,
    transactionType: type === 'income' ? 'credit' : type === 'expense' ? 'debit' : type,
    merchant: normalizeMerchant(typeof merchant === 'string' ? merchant : undefined),
    amount: Math.abs(Number(amount)),
    category,
    currency: currencyOf(userText, Math.abs(Number(amount)), wallet.currency) ?? wallet.currency,
    note: note || undefined,
    source: 'chat',
  });
  const wrote = payableFigures(userText).some(({ values }) => values.some((value) => Math.abs(value - draft.amount) < 0.005));
  if (!wrote) {
    throw new ToolInputError('The user did not write that amount. Ask them for it');
  }
  return draft;
}

/** A new transaction with nothing left to fill in. */
const ProposalSchema = CreateTransactionSchema.extend({
  transactionDate: calendarDay,
  transactionType: CreateTransactionSchema.shape.transactionType.unwrap(),
  amount: z.number().positive().pipe(CreateTransactionSchema.shape.amount),
  currency: CreateTransactionSchema.shape.currency.unwrap(),
  source: z.literal('chat'),
});

function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const { success, data, error } = schema.safeParse(input);
  if (success) return data;
  throw new ToolInputError(error.issues.map(({ path, message }) => `${path.join('.')} ${message}`).join('; '));
}
