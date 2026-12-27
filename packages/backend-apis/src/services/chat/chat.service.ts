import type OpenAI from 'openai';
import { User } from '../../../../temporal-workflows/src/models';
import { resolveLanguage } from '../../../../temporal-workflows/src/shared/alert-i18n';
import { estimateTokens, tokensUsedToday } from '../../../../temporal-workflows/src/shared/ai-usage';
import { addDays, monthDays, monthOf, startOfDay } from '../../../../temporal-workflows/src/shared/calendar';
import { describeError } from '../../../../temporal-workflows/src/shared/describe-error';
import { payableFigures } from '../../../../temporal-workflows/src/shared/figures';
import { today, walletSettings } from '../../../../temporal-workflows/src/shared/wallet-settings';
import { config } from '../../config/environment';
import { ApiError } from '../../http/errors';
import {
  HISTORY_MESSAGES,
  HISTORY_TOKENS,
  MAX_CALLS_PER_STEP,
  MAX_TOOL_RESULT_CHARS,
  MAX_TOOL_STEPS,
  type ChatStreamEvent,
  type ChatStreamRequest,
  type ChatTurn,
  type ProposedTransaction,
} from '../../types/chat.types';
import { logger } from '../../utils/logger';
import { INSTRUCTIONS } from './chat.prompts';
import { PROPOSE, TOOL_EXECUTORS, ToolInputError, toolsFor, type ToolContext } from './chat.tools';
import { CheckedText, type AnswerFacts } from './checked-text';
import { streamModel, type ModelTurn, type ToolCall } from './model-stream';
import { fitResult } from './tool-result';

/** Written by code, so that they are the same every time and cost no tokens. */
const REPLIES = {
  en: {
    proposed: 'I prepared the transaction. Review it and confirm to save it.',
    unsure: 'I could not find that in your data. Could you ask it another way?',
  },
  es: {
    proposed: 'Preparé la transacción. Revísala y confírmala para guardarla.',
    unsure: 'No encontré eso en tus datos. ¿Me lo preguntas de otra forma?',
  },
};

export class ChatService {
  /** Set once the provider refuses tool definitions but answers without them. */
  private usesTextProtocol = false;

  /** Rejects the message, before any model call, when the tenant used its day's tokens. */
  async assertWithinDailyLimit(userId: string): Promise<void> {
    if ((await tokensUsedToday(userId, 'chat')) < config.litellm.chatDailyTokenLimit) return;
    const wallet = await walletSettings(userId);
    const resetsAt = startOfDay(addDays(today(wallet), 1), wallet.timezone).toISOString();
    throw new ApiError(429, 'AI_DAILY_LIMIT', `You reached today's limit of the assistant. It is available again at ${resetsAt}`, {
      resetsAt,
    });
  }

  async *stream({ userId, message, history = [], signal }: ChatStreamRequest): AsyncGenerator<ChatStreamEvent> {
    const [wallet, user] = await Promise.all([walletSettings(userId), User.findById(userId).select('language').lean()]);
    const replies = REPLIES[resolveLanguage(user?.language)];
    const recent = recentTurns(history);
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: INSTRUCTIONS },
      ...recent,
      { role: 'user', content: `[Today is ${today(wallet)}. Currency: ${wallet.currency}]\n${message}` },
    ];
    const said = [...recent.filter(({ role }) => role === 'user').map(({ content }) => content), message];
    const context: ToolContext = { wallet, userText: said.join('\n') };
    const tools = toolsFor(context.userText);
    const { year, month } = monthOf(today(wallet));
    const { first, last } = monthDays(year, month);
    const facts: AnswerFacts = {
      results: recent.filter(({ role }) => role === 'assistant').map(({ content }) => content),
      asked: said.flatMap((text) => [text, ...payableFigures(text).flatMap(({ values }) => values)]),
      days: [today(wallet), first, last],
    };

    for (let step = 0; ; step++) {
      const text = new CheckedText(facts);
      const turn = this.ask({ userId, messages, tools, mayCallTools: step < MAX_TOOL_STEPS, signal });
      let next: IteratorResult<string, ModelTurn>;
      try {
        while (!(next = await turn.next()).done) {
          const delta = text.push(next.value);
          if (delta) yield { type: 'delta', text: delta };
        }
      } catch (error) {
        if (signal?.aborted) return;
        throw new Error(`Chat model ${config.litellm.chatModel} failed: ${(error as Error).message}`, { cause: error });
      }
      const rest = text.end();
      if (rest) yield { type: 'delta', text: rest };

      const { calls, finishReason } = next.value;
      if (calls.length === 0 || step === MAX_TOOL_STEPS) {
        if (text.dropped > 0) logger.warn('Chat answer had figures that are not in the data', { dropped: text.dropped });
        if (text.isEmpty) yield { type: 'delta', text: replies.unsure };
        yield { type: 'done', reason: finishReason };
        return;
      }

      const asked = calls.slice(0, MAX_CALLS_PER_STEP);
      messages.push({
        role: 'assistant',
        content: '',
        tool_calls: asked.map(({ id, name, arguments: args }) => ({
          id,
          type: 'function',
          function: { name, arguments: JSON.stringify(argumentsOf(args)) },
        })),
      });
      let proposals = 0;
      for (const call of asked) {
        if (signal?.aborted) return;
        const input = argumentsOf(call.arguments);
        yield { type: 'tool_call', id: call.id, name: call.name, input };
        const { output, isError } = await runTool(call, input, context);
        const content = fitResult(output, MAX_TOOL_RESULT_CHARS);
        const shown: unknown = JSON.parse(content);
        yield { type: 'tool_result', id: call.id, output: shown, isError };
        if (call.name === PROPOSE && !isError) {
          proposals += 1;
          yield { type: 'proposal', transaction: output as ProposedTransaction };
        }
        facts.results.push(shown);
        facts.days.push(input);
        messages.push({ role: 'tool', tool_call_id: call.id, content });
      }
      // A draft needs no comment from the model.
      if (proposals === asked.length) {
        yield { type: 'delta', text: replies.proposed };
        yield { type: 'done', reason: 'stop' };
        return;
      }
    }
  }

  /** Asks with the provider's tools and, if it refuses them, once more with text. */
  private async *ask(request: Omit<Parameters<typeof streamModel>[0], 'asText'>): AsyncGenerator<string, ModelTurn> {
    if (!this.usesTextProtocol) {
      try {
        return yield* streamModel({ ...request, asText: false });
      } catch (error) {
        if (![400, 404, 422].includes((error as { status?: number }).status ?? 0)) throw error;
      }
    }
    const turn = yield* streamModel({ ...request, asText: true });
    this.usesTextProtocol = true;
    return turn;
  }
}

async function runTool(call: ToolCall, input: Record<string, unknown>, context: ToolContext) {
  try {
    const tool = Object.hasOwn(TOOL_EXECUTORS, call.name) ? TOOL_EXECUTORS[call.name] : undefined;
    if (!tool) throw new ToolInputError('There is no such tool');
    return { output: await tool(context, input), isError: false };
  } catch (error) {
    if (error instanceof ToolInputError) return { output: { error: error.message }, isError: true };
    logger.error('Chat tool failed', { tool: call.name, error: describeError(error) });
    return { output: { error: 'The lookup failed' }, isError: true };
  }
}

function argumentsOf(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The end of the conversation that fits, beginning with a message of the user. */
function recentTurns(history: ChatTurn[]): ChatTurn[] {
  let left = HISTORY_TOKENS;
  const recent = history.slice(-HISTORY_MESSAGES);
  let start = recent.length;
  while (start > 0) {
    left -= estimateTokens(recent[start - 1].content);
    if (left < 0) break;
    start -= 1;
  }
  const kept = recent.slice(start);
  const first = kept.findIndex(({ role }) => role === 'user');
  return first === -1 ? [] : kept.slice(first);
}
