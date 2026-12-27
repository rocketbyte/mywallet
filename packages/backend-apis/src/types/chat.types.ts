import { z } from 'zod';
import type { TransactionType } from '../../../temporal-workflows/src/shared/categories';

export const SSE_RETRY_MS = 2000;
export const SSE_HEARTBEAT_MS = 15_000;

const MAX_MESSAGE_CHARS = 4_000;
const MAX_HISTORY_TURNS = 40;
const MAX_TURN_CHARS = 8_000;

const ChatTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(MAX_TURN_CHARS),
});

export const ChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
  history: z.array(ChatTurnSchema).max(MAX_HISTORY_TURNS).optional(),
});

/** Rounds of lookups in one message; after them the model must answer. */
export const MAX_TOOL_STEPS = 3;
/** Lookups run in one round. */
export const MAX_CALLS_PER_STEP = 4;
/** Longest answer, in tokens. */
export const MAX_ANSWER_TOKENS = 800;
/** Of the conversation, the last six exchanges and at most this many tokens. */
export const HISTORY_MESSAGES = 12;
export const HISTORY_TOKENS = 1_500;
export const MAX_TOOL_RESULT_CHARS = 4_000;

export type ChatStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; output: unknown; isError?: boolean }
  /** A draft for the user to confirm. Nothing was stored. */
  | { type: 'proposal'; transaction: ProposedTransaction }
  | { type: 'done'; reason: string }
  | { type: 'error'; error: string; message: string; requestId?: string };

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatStreamRequest {
  userId: string;
  message: string;
  history?: ChatTurn[];
  signal?: AbortSignal;
}

/** Ready to send to `POST /api/transactions` as it is. */
export interface ProposedTransaction {
  /** A day, `YYYY-MM-DD`, in the tenant's timezone. */
  transactionDate: string;
  transactionType: TransactionType;
  merchant: string;
  amount: number;
  category: string;
  currency: string;
  note?: string | null;
  source: 'chat';
}
