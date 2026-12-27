/** One streamed call to the chat model, with the provider's tools or the text protocol. */
import type OpenAI from 'openai';
import { recordAiUsage, usageOf } from '../../../../temporal-workflows/src/shared/ai-usage';
import { MAX_ANSWER_TOKENS } from '../../types/chat.types';
import { CHAT_MODEL, getAiClient } from './ai-gateway';
import { textProtocol } from './chat.prompts';

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export interface ToolCall {
  id: string;
  name: string;
  /** The JSON the model wrote. */
  arguments: string;
}

export interface ModelTurn {
  calls: ToolCall[];
  finishReason: string;
}

export interface ModelRequest {
  userId: string;
  messages: Message[];
  tools: OpenAI.Chat.Completions.ChatCompletionTool[];
  /** False for the last call of a message, which must answer. */
  mayCallTools: boolean;
  /** Set for providers without tool calls. */
  asText: boolean;
  signal?: AbortSignal;
}

/** Yields the text of the answer as it arrives, and returns the lookups asked for. */
export async function* streamModel(request: ModelRequest): AsyncGenerator<string, ModelTurn> {
  const body = bodyOf(request);
  let received = '';
  let reported: OpenAI.CompletionUsage | null | undefined;
  let isComplete = false;
  try {
    const stream = await getAiClient().chat.completions.create(body, { signal: request.signal });
    const calls: ToolCall[] = [];
    let finishReason = 'stop';
    let isJson: boolean | undefined;
    let held = '';
    for await (const chunk of stream) {
      reported = chunk.usage ?? reported;
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      finishReason = choice.finish_reason ?? finishReason;
      for (const { index, id, function: call } of choice.delta?.tool_calls ?? []) {
        const at = index ?? calls.length;
        calls[at] ??= { id: id ?? `call_${at}`, name: '', arguments: '' };
        calls[at].name += call?.name ?? '';
        calls[at].arguments += call?.arguments ?? '';
      }
      const text = choice.delta?.content;
      if (!text) continue;
      received += text;
      held += text;
      // A reply that starts as JSON is a call of the text protocol, which some models
      // write even when they were given tools.
      isJson ??= held.trimStart() ? /^(?:\{|```)/.test(held.trimStart()) : undefined;
      if (isJson === false) {
        yield held;
        held = '';
      }
    }
    isComplete = true;
    if (isJson) {
      const call = callInText(held);
      if (call) calls.push(call);
    }
    received += calls.length > 0 ? JSON.stringify(calls) : '';
    return { calls: calls.filter(Boolean), finishReason };
  } finally {
    // An interrupted call used its tokens too.
    const usage = usageOf(reported, JSON.stringify([body.messages, body.tools]), received);
    await recordAiUsage({ userId: request.userId, feature: 'chat' }, CHAT_MODEL, usage, { failed: !isComplete });
  }
}

function bodyOf({ messages, tools, mayCallTools, asText }: ModelRequest) {
  const base = { model: CHAT_MODEL, max_tokens: MAX_ANSWER_TOKENS, temperature: 0.3, stream: true as const };
  if (!asText) {
    return {
      ...base,
      messages,
      tools,
      // Some providers reject a conversation with tool calls that no longer defines them.
      ...(!mayCallTools && { tool_choice: 'none' as const }),
      stream_options: { include_usage: true },
    };
  }
  const [system, ...rest] = messages;
  const instructions = mayCallTools ? `${textOf(system)}\n\n${textProtocol(tools)}` : textOf(system);
  return { ...base, tools: undefined, messages: [{ role: 'system' as const, content: instructions }, ...rest.map(asPlainText)] };
}

/** The service only writes messages of plain text. */
function textOf({ content }: Message): string {
  return typeof content === 'string' ? content : '';
}

/** Tool calls and results as the text protocol writes them. */
function asPlainText(message: Message): Message {
  if (message.role === 'tool') return { role: 'user', content: `{"tool_result": ${textOf(message)}}` };
  if (message.role !== 'assistant' || !message.tool_calls) return message;
  const lines = message.tool_calls.flatMap((call) =>
    call.type === 'function' ? [`{"name": "${call.function.name}", "arguments": ${call.function.arguments}}`] : [],
  );
  return { role: 'assistant', content: lines.join('\n') };
}

function callInText(text: string): ToolCall | null {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  // A model may add a second call or a sentence after the first line.
  for (const candidate of [json, json.split('\n')[0]]) {
    try {
      const { name, arguments: args } = JSON.parse(candidate) as { name?: unknown; arguments?: unknown };
      if (typeof name === 'string') return { id: 'call_text', name, arguments: JSON.stringify(args ?? {}) };
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}
