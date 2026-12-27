/** The AI gateway over any OpenAI-compatible API. */
import OpenAI from 'openai';
import {
  AIGatewayInterface,
  ExtractionRequest,
  ExtractionResult,
  ToolChatRequest,
  ToolChatResult,
  ToolsUnsupportedError,
} from '../../../../application/interfaces/gateways/ai-gateway.interface';
import { recordAiUsage, usageOf } from '../../../../shared/ai-usage';
import { parseJsonContent } from './parse-json-content';
import { isToolsUnsupportedError } from './tools-support';

/**
 * Models that must NOT be sent OpenAI-style strict `response_format:
 * json_object`. Reasoning models (e.g. gpt-oss on Groq) emit hidden reasoning
 * before the final answer; under strict server-side JSON validation the
 * validated channel can come back empty, yielding Groq's
 * `json_validate_failed` with an empty `failed_generation`. For these we skip
 * the constraint and rely on `parseJsonContent` to recover the JSON instead.
 * `cf/` (Cloudflare Workers AI) also doesn't support the param.
 */
function supportsStrictJsonObject(modelName: string): boolean {
  const m = modelName.toLowerCase();
  if (m.startsWith('cf/')) return false;
  if (m.includes('gpt-oss')) return false;
  return true;
}

export class OpenAIGateway implements AIGatewayInterface {
  private readonly client: OpenAI;
  private readonly modelName: string;

  constructor(config: { apiKey: string; model: string; endpoint?: string }) {
    this.modelName = config.model || 'gpt-4o-mini';
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.endpoint || 'https://api.openai.com/v1',
      // Temporal retries; retries hidden here would be calls nobody counts.
      maxRetries: 0,
    });
  }

  async extractStructuredData(request: ExtractionRequest): Promise<ExtractionResult> {
    const { message, usage } = await this.complete(request);
    return { data: jsonOf(message.content), usage };
  }

  async chatWithTools(request: ToolChatRequest): Promise<ToolChatResult> {
    const tools = request.tools.map((tool) => ({ type: 'function' as const, function: { ...tool } }));
    try {
      const { message, usage } = await this.complete(request, tools);
      const toolCalls = (message.tool_calls ?? []).flatMap((call) =>
        call.type === 'function' ? [{ id: call.id, name: call.function.name, arguments: call.function.arguments }] : [],
      );
      return { toolCalls, data: toolCalls.length > 0 ? null : jsonOf(message.content), usage };
    } catch (error) {
      if (isToolsUnsupportedError(error)) throw new ToolsUnsupportedError(this.modelName, (error as Error).message);
      throw error;
    }
  }

  getModelName(): string {
    return this.modelName;
  }

  /** The one place a model is called, so that every call is counted. */
  private async complete(request: ExtractionRequest, tools?: OpenAI.Chat.Completions.ChatCompletionTool[]) {
    const messages = [
      { role: 'system' as const, content: request.systemPrompt },
      { role: 'user' as const, content: request.userPrompt },
    ];
    const sent = JSON.stringify(tools ? { messages, tools } : messages);
    let completion;
    try {
      completion = await this.client.chat.completions.create({
        model: this.modelName,
        messages,
        ...(tools && { tools }),
        ...(supportsStrictJsonObject(this.modelName) && { response_format: { type: 'json_object' as const } }),
        temperature: request.temperature ?? 0.1,
        max_tokens: request.maxTokens ?? 500,
      });
    } catch (error) {
      await recordAiUsage(request.caller, this.modelName, usageOf(null, sent, ''), { failed: true });
      throw error;
    }
    const message = completion.choices[0]?.message ?? { content: null, tool_calls: undefined };
    const received = `${message.content ?? ''}${message.tool_calls ? JSON.stringify(message.tool_calls) : ''}`;
    const usage = usageOf(completion.usage, sent, received);
    await recordAiUsage(request.caller, this.modelName, usage);
    return { message, usage };
  }
}

function jsonOf(content: string | null): unknown {
  try {
    return content ? parseJsonContent(content) : null;
  } catch {
    return null;
  }
}
