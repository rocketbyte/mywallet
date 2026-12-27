/**
 * Has the model write a report, in at most two calls, and accepts only a text whose
 * figures were supplied to it.
 *
 * The first call may ask for lookups instead of answering. The second has no tools: it
 * carries the results of the lookups, or what was wrong with the first answer.
 */
import { AIGatewayInterface, ToolCallRequest, ToolsUnsupportedError } from '../interfaces/gateways/ai-gateway.interface';
import {
  AnalysisToolCallRecord,
  AnalysisToolInterface,
  AnalysisToolScope,
} from '../interfaces/analysis/financial-analyzer.interface';
import type { AiCaller, TokenUsage } from '../../shared/ai-usage';
import { unsuppliedFigures } from '../../shared/figures';

/** Lookups run for one request of the model; it may ask for more, but does not get them. */
const MAX_TOOL_CALLS = 4;

/** A provider that just failed needs a moment before the second and last call. */
const PAUSE_AFTER_FAILURE_MS = 5_000;

/** Both calls failed, so there is no answer to judge. Asking again would break the limit. */
export class ModelUnavailableError extends Error {
  readonly name = 'ModelUnavailableError';
}

export interface ReportRequest<T> {
  caller: AiCaller;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  tools: AnalysisToolInterface[];
  scope: AnalysisToolScope;
  /** The figures the text may use, besides those the lookups return. */
  facts: unknown;
  /** The report in the model's answer, or null when it has another shape. */
  parse: (answer: unknown) => T | null;
  textOf: (report: T) => string;
  heartbeat?: () => void;
  pauseMs?: number;
}

export interface GeneratedReport<T> {
  /** Null when neither answer was usable: the caller writes the text from its figures. */
  report: T | null;
  toolCalls: AnalysisToolCallRecord[];
  tokensIn: number;
  tokensOut: number;
}

export async function generateReport<T>(
  gateway: AIGatewayInterface,
  request: ReportRequest<T>,
): Promise<GeneratedReport<T>> {
  const { caller, systemPrompt, userPrompt, temperature, maxTokens, heartbeat } = request;
  const prompt = { caller, systemPrompt, temperature, maxTokens };
  const facts: unknown[] = [request.facts];
  const used = { tokensIn: 0, tokensOut: 0 };
  const count = ({ tokensIn, tokensOut }: TokenUsage) => {
    used.tokensIn += tokensIn;
    used.tokensOut += tokensOut;
  };
  let toolCalls: AnalysisToolCallRecord[] = [];
  let addition = '';

  try {
    heartbeat?.();
    const first = await gateway.chatWithTools({
      ...prompt,
      userPrompt,
      tools: request.tools.map((tool) => tool.definition),
    });
    count(first.usage);
    if (first.toolCalls.length > 0) {
      const lookups = await runLookups(first.toolCalls, request);
      toolCalls = lookups.map(({ name, args, ms }) => ({ name, args, ms }));
      const results = lookups.map(({ name, args, result }) => ({ name, args, result }));
      facts.push(lookups.map(({ result }) => result));
      addition = `Results of the lookups you asked for:\n${JSON.stringify(results)}`;
    } else {
      const report = request.parse(first.data);
      const wrong = report === null ? [] : unsuppliedFigures(request.textOf(report), facts);
      if (report !== null && wrong.length === 0) return { report, toolCalls, ...used };
      addition =
        report === null
          ? 'Your previous answer did not have the JSON shape asked for.'
          : `Your previous answer had figures that are not in the data: ${wrong.join('; ')}. Use only figures from the data.`;
    }
  } catch (error) {
    if (!(error instanceof ToolsUnsupportedError)) {
      await new Promise((resolve) => setTimeout(resolve, request.pauseMs ?? PAUSE_AFTER_FAILURE_MS));
    }
  }

  heartbeat?.();
  const last = await gateway
    .extractStructuredData({ ...prompt, userPrompt: addition ? `${userPrompt}\n\n${addition}` : userPrompt })
    .catch((error: Error) => {
      throw new ModelUnavailableError(error.message);
    });
  count(last.usage);
  const report = request.parse(last.data);
  const isSound = report !== null && unsuppliedFigures(request.textOf(report), facts).length === 0;
  return { report: isSound ? report : null, toolCalls, ...used };
}

/** The tenant comes from the scope, never from what the model wrote. */
async function runLookups<T>(calls: ToolCallRequest[], { tools, scope, heartbeat }: ReportRequest<T>) {
  const lookups = [];
  for (const call of calls.slice(0, MAX_TOOL_CALLS)) {
    heartbeat?.();
    const args = parseArgs(call.arguments);
    const tool = tools.find(({ definition }) => definition.name === call.name);
    const started = Date.now();
    let result: unknown;
    try {
      result = tool ? await tool.execute(args, scope) : { error: `Unknown tool: ${call.name}` };
    } catch {
      result = { error: 'the lookup failed' };
    }
    lookups.push({ name: call.name, args, result, ms: Date.now() - started });
  }
  return lookups;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
