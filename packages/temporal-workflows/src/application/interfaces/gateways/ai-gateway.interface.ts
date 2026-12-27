/**
 * AI Gateway Interfaces (Layer 2 - Application)
 * Defines contracts for AI provider implementations
 * Follows Dependency Inversion Principle
 */

import type { AiCaller, TokenUsage } from '../../../shared/ai-usage';

/**
 * Base AI Gateway for generic AI operations. Implementations record the tokens of
 * every call, failed ones included.
 */
export interface AIGatewayInterface {
  /**
   * Extract structured data from unstructured text
   */
  extractStructuredData(request: ExtractionRequest): Promise<ExtractionResult>;

  /**
   * One call with OpenAI-format tools. Returns either the lookups the model asks
   * for or its final answer.
   * Throws ToolsUnsupportedError when the provider/model rejects tools,
   * so callers can fall back to extractStructuredData.
   */
  chatWithTools(request: ToolChatRequest): Promise<ToolChatResult>;

  /**
   * Get model name being used
   */
  getModelName(): string;
}

/**
 * Thrown by chatWithTools when the active provider/model does not support
 * tool calling. Callers degrade to the single-shot extractStructuredData
 * path — this error must therefore never be treated as fatal.
 */
export class ToolsUnsupportedError extends Error {
  constructor(model: string, cause?: string) {
    super(`Model ${model} does not support tool calling${cause ? `: ${cause}` : ''}`);
    this.name = 'ToolsUnsupportedError';
  }
}

/** OpenAI-format tool (function) definition. */
export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  /** Raw JSON string of arguments as produced by the model. */
  arguments: string;
}

export interface ExtractionRequest {
  caller: AiCaller;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ExtractionResult {
  /** The JSON of the answer, not validated; null when the answer was not JSON. */
  data: unknown;
  usage: TokenUsage;
}

export interface ToolChatRequest extends ExtractionRequest {
  tools: ToolDefinition[];
}

export interface ToolChatResult extends ExtractionResult {
  /** Non-empty when the model wants tools executed before answering. */
  toolCalls: ToolCallRequest[];
}
