/**
 * Tests for the financial analyzer strategy layer:
 *   - FinancialAnalyzerRegistry resolution
 *   - at most two model calls (lookups, checked figures, failures)
 *   - server-side tenant scoping of tools
 *   - localized deterministic output + language directive in prompts
 *   - single-shot fallback when the model has no tool support
 *
 * Run with:
 *   npx tsx --test packages/temporal-workflows/src/infrastructure/analysis/__tests__/financial-analyzer.test.ts
 *
 * All AI gateways here are in-memory stubs — no Mongo, no network.
 */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AIGatewayInterface,
  ExtractionRequest,
  ToolChatRequest,
  ToolChatResult,
  ToolsUnsupportedError,
} from '../../../application/interfaces/gateways/ai-gateway.interface';
import {
  AnalysisToolInterface,
  FinancialAnalyzerRegistry,
} from '../../../application/interfaces/analysis/financial-analyzer.interface';
import { generateReport, ModelUnavailableError } from '../../../application/analysis/generate-report';
import { isToolsUnsupportedError } from '../../external/ai/openai/tools-support';
import { dailyFacts } from '../daily-facts';
import { unsuppliedFigures } from '../../../shared/figures';
import { DailyFinancialAnalyzer } from '../daily-financial.analyzer';
import { MonthlyFinancialAnalyzer } from '../monthly-financial.analyzer';
import { DailyAnalysisContext, MonthlyAnalysisContext } from '../../../shared/types';

// --- stubs -------------------------------------------------------------------

const USAGE = { tokensIn: 10, tokensOut: 3, isEstimate: false };

const answer = (data: unknown): ToolChatResult => ({ toolCalls: [], data, usage: USAGE });

function gatewayFromScript(
  script: (round: number, request: ToolChatRequest) => ToolChatResult
): AIGatewayInterface {
  let round = 0;
  return {
    extractStructuredData: async () => {
      throw new Error('extractStructuredData must not be called on the tool path');
    },
    chatWithTools: async (request) => script(round++, request),
    getModelName: () => 'stub-model',
  };
}

const stepRepo = {
  getActiveStep: async () => ({
    stepKey: 'analyze_day',
    systemPrompt: 'sys — write in {{language}}',
    userPromptTemplate: 'analyze {{currency}} in {{language}}',
    temperature: 0.1,
    maxTokens: 200,
    version: 3,
  }),
} as any;

function dailyContext(overrides: Partial<DailyAnalysisContext> = {}): DailyAnalysisContext {
  return {
    userId: 'tenant-a',
    analysisDate: '2026-07-15',
    currency: 'USD',
    language: 'en',
    transactions: [
      {
        id: 't1', merchant: 'Cafe', amount: 12, currency: 'USD',
        transactionType: 'debit', category: 'Food', transactionDate: '2026-07-15T10:00:00.000Z',
      },
    ],
    totals: { income: 0, expenses: 12, net: -12 },
    balance: 100,
    budgetSnapshot: null,
    priorSummaries: [],
    promptVersion: 3,
    ...overrides,
  };
}

// --- gateway helpers -------------------------------------------------------------

test('isToolsUnsupportedError treats 4xx schema rejections as no-tool-support, never auth/rate/server errors', () => {
  assert.ok(isToolsUnsupportedError({ status: 400, message: "'tools' is not supported by this model" }));
  assert.ok(isToolsUnsupportedError({ status: 422, message: 'function calling unavailable' }));
  assert.ok(isToolsUnsupportedError({ status: 400, message: "required properties at '/messages/2' are 'role,content'" }), 'tool-conversation shape rejection (Cloudflare) triggers fallback');
  assert.ok(!isToolsUnsupportedError({ status: 401, message: 'invalid api key' }), 'auth failure must surface');
  assert.ok(!isToolsUnsupportedError({ status: 429, message: 'rate limited' }), 'rate limit must surface for retry/backoff');
  assert.ok(!isToolsUnsupportedError({ status: 500, message: 'tools exploded' }), '5xx is a real failure, not lack of support');
  assert.ok(!isToolsUnsupportedError(new Error('network down')));
});

// --- registry ------------------------------------------------------------------

test('registry resolves analyzers by kind and rejects unknown kinds and duplicates', () => {
  const gw = gatewayFromScript(() => answer({}));
  const registry = new FinancialAnalyzerRegistry();
  const daily = new DailyFinancialAnalyzer(gw, stepRepo);
  registry.register(daily);
  registry.register(new MonthlyFinancialAnalyzer(gw, stepRepo));

  assert.equal(registry.get('daily'), daily);
  assert.deepEqual(registry.kinds().sort(), ['daily', 'monthly']);
  assert.throws(() => registry.get('weekly' as 'daily'), /No analyzer registered/);
  assert.throws(() => registry.register(new DailyFinancialAnalyzer(gw, stepRepo)), /already registered/);
});

// --- writing a report in at most two calls -------------------------------------

const lookup = (name: string, args = '{}'): ToolChatResult => ({
  toolCalls: [{ id: 'c1', name, arguments: args }],
  data: null,
  usage: USAGE,
});

/** A gateway that answers from a list, in order, and keeps every request it got. */
function scripted(answers: (ToolChatResult | Error)[]) {
  const requests: (ExtractionRequest & { tools?: unknown[] })[] = [];
  const next = async (request: ExtractionRequest) => {
    requests.push(request);
    const result = answers[requests.length - 1];
    if (!result) throw new Error('an extra model call');
    if (result instanceof Error) throw result;
    return result;
  };
  const gateway: AIGatewayInterface = { extractStructuredData: next, chatWithTools: next, getModelName: () => 'stub-model' };
  return { gateway, requests };
}

const rowsTool = (onRun: (args: unknown, userId: string) => void = () => {}): AnalysisToolInterface => ({
  definition: { name: 'rows', description: 'rows', parameters: { type: 'object', properties: {} } },
  execute: async (args, scope) => {
    onRun(args, scope.userId);
    return { total: 777 };
  },
});

const report = (gateway: AIGatewayInterface, tools = [rowsTool()]) =>
  generateReport(gateway, {
    caller: { userId: 'tenant-a', feature: 'analyze_day' },
    systemPrompt: 's',
    userPrompt: 'u',
    tools,
    scope: { userId: 'tenant-a' },
    facts: { expenses: 950 },
    parse: (data) => (typeof (data as { text?: unknown })?.text === 'string' ? (data as { text: string }).text : null),
    textOf: (text) => text,
    pauseMs: 0,
  });

test('a lookup runs for the tenant of the scope, and the second call has its result and no tools', async () => {
  const seen: string[] = [];
  const { gateway, requests } = scripted([lookup('rows', '{"userId":"tenant-EVIL"}'), answer({ text: 'Total 777' })]);
  const result = await report(gateway, [rowsTool((_args, userId) => seen.push(userId))]);

  assert.deepEqual(seen, ['tenant-a']);
  assert.equal(result.report, 'Total 777', 'a figure from a lookup is a supplied one');
  assert.equal(requests.length, 2);
  assert.match(requests[1].userPrompt, /777/);
  assert.equal(requests[1].tools, undefined);
  assert.equal(result.toolCalls[0].name, 'rows');
  assert.deepEqual([result.tokensIn, result.tokensOut], [20, 6], 'the tokens of both calls, apart');
});

test('a model that keeps asking for lookups gets no third call', async () => {
  const { gateway, requests } = scripted([lookup('rows'), lookup('rows')]);
  const result = await report(gateway);
  assert.equal(result.report, null);
  assert.equal(requests.length, 2);
});

test('an unknown lookup is answered with an error', async () => {
  const { gateway, requests } = scripted([lookup('nope'), answer({ text: 'ok' })]);
  assert.equal((await report(gateway)).report, 'ok');
  assert.match(requests[1].userPrompt, /Unknown tool/);
});

test('an invented figure is named and the text is written once more', async () => {
  const { gateway, requests } = scripted([answer({ text: 'You spent $1,300' }), answer({ text: 'You spent $950' })]);
  assert.equal((await report(gateway)).report, 'You spent $950');
  assert.match(requests[1].userPrompt, /1,300/);
});

test('a figure invented twice, or two answers without the shape, give no text', async () => {
  for (const bad of [{ text: 'You spent $1,300' }, { other: 1 }, null]) {
    const { gateway, requests } = scripted([answer(bad), answer(bad)]);
    assert.equal((await report(gateway)).report, null);
    assert.equal(requests.length, 2);
  }
});

test('a failed call is followed by one more, and then the failure is reported', async () => {
  const recovered = scripted([new Error('503'), answer({ text: 'ok' })]);
  assert.equal((await report(recovered.gateway)).report, 'ok');
  const down = scripted([new Error('503'), new Error('503')]);
  await assert.rejects(report(down.gateway), ModelUnavailableError);
  assert.equal(down.requests.length, 2);
});

// --- analyzers -----------------------------------------------------------------

test('daily analyzer returns localized deterministic empty-day result without any AI call', async () => {
  let called = 0;
  const gw = gatewayFromScript(() => {
    called++;
    return answer({});
  });
  const analyzer = new DailyFinancialAnalyzer(gw, stepRepo);

  const es = await analyzer.analyze(dailyContext({ transactions: [], language: 'es' }));
  assert.equal(es.summary, 'Sin transacciones ayer.');
  assert.match(es.fullSummary, /No se registraron transacciones/);

  const en = await analyzer.analyze(dailyContext({ transactions: [], language: 'en' }));
  assert.equal(en.summary, 'No transactions yesterday.');

  assert.equal(called, 0, 'no AI call for an empty day');
});

test('daily analyzer renders the language directive into system and user prompts', async () => {
  let capturedSystem = '';
  let capturedUser = '';
  const gw = gatewayFromScript((_round, request) => {
    capturedSystem = request.systemPrompt;
    capturedUser = request.userPrompt;
    return answer({ summary: 'resumen', fullSummary: 'texto', suggestions: [] });
  });
  const analyzer = new DailyFinancialAnalyzer(gw, stepRepo);

  const out = await analyzer.analyze(dailyContext({ language: 'es' }));
  assert.match(capturedSystem, /Spanish/);
  assert.match(capturedUser, /Spanish/);
  assert.equal(out.summary, 'resumen');
  assert.equal(out.modelMeta.promptVersion, 3);
});

test('daily analyzer falls back to the single-shot path when the model rejects tools', async () => {
  let extractCalls = 0;
  const gw: AIGatewayInterface = {
    chatWithTools: async () => {
      throw new ToolsUnsupportedError('stub-model');
    },
    extractStructuredData: async () => {
      extractCalls++;
      return {
        data: { summary: 'fallback ok', fullSummary: 'text', suggestions: [] },
        usage: { tokensIn: 90, tokensOut: 7, isEstimate: false },
      };
    },
    getModelName: () => 'stub-model',
  };
  const analyzer = new DailyFinancialAnalyzer(gw, stepRepo);

  const out = await analyzer.analyze(dailyContext());
  assert.equal(extractCalls, 1);
  assert.equal(out.summary, 'fallback ok');
  assert.equal(out.modelMeta.tokensIn, 90);
  assert.equal(out.modelMeta.tokensOut, 7);
  assert.equal(out.modelMeta.toolCalls, undefined, 'no tool calls recorded on the fallback path');
});

test('monthly analyzer records tool calls in modelMeta and truncates the note', async () => {
  // The requested tool name is deliberately NOT in the monthly toolset: the
  // loop answers it with an error result and records it — no database needed.
  const { gateway } = scripted([
    lookup('notARealTool', '{"year":2026,"month":6}'),
    answer({ note: 'nota '.repeat(200).trim() }),
  ]);
  const analyzer = new MonthlyFinancialAnalyzer(gateway, stepRepo);

  const ctx: MonthlyAnalysisContext = {
    userId: 'tenant-a', year: 2026, month: 7, currency: 'USD', language: 'es',
    dailyCount: 2, dailySummaries: ['d1', 'd2'],
    totals: { income: 100, expenses: 50, net: 50 }, balance: 500,
    budgetSnapshot: null, priorMonthNote: null, sourceHash: 'h', existing: null, promptVersion: 3,
  };
  const out = await analyzer.analyze(ctx);

  assert.ok(out.note.length <= 480);
  assert.ok(out.modelMeta.toolCalls);
  assert.equal(out.modelMeta.toolCalls.length, 1);
  assert.equal(out.modelMeta.toolCalls[0].name, 'notARealTool');
  assert.deepEqual(out.modelMeta.toolCalls[0].args, { year: 2026, month: 6 });
});

// --- anomalies and figures (openspec transaction-analysis) -------------------------

test('a possible duplicate is reported even if the model does not mention it', async () => {
  const { gateway } = scripted([answer({ summary: 'A quiet day.', fullSummary: 'Nothing special.', suggestions: [] })]);
  const out = await new DailyFinancialAnalyzer(gateway, stepRepo).analyze(
    dailyContext({ anomalies: [{ kind: 'possible_duplicate', merchant: 'Bravo', amount: 950 }] }),
  );
  assert.equal(out.summary, 'A quiet day.');
  assert.match(out.suggestions[0].title, /duplicate/);
  assert.match(out.suggestions[0].body, /Bravo charged \$950\.00 twice/);
});

test('the model’s suggestion about a flagged merchant is not repeated', async () => {
  const suggestions = [
    { id: 'a', title: 'Bravo twice', body: 'Check it', urgency: 'info' },
    { id: 'b', title: 'Cook at home', body: 'It is cheaper', urgency: 'whatever' },
    { title: 'no body' },
  ];
  const { gateway } = scripted([answer({ summary: 's', fullSummary: 'f', suggestions })]);
  const out = await new DailyFinancialAnalyzer(gateway, stepRepo).analyze(
    dailyContext({ anomalies: [{ kind: 'possible_duplicate', merchant: 'Bravo', amount: 950 }], language: 'es' }),
  );
  assert.deepEqual(out.suggestions.map((s) => s.title), ['Posible cobro duplicado', 'Cook at home']);
  assert.equal(out.suggestions[1].urgency, 'info');
});

test('an amount invented twice is replaced by a text with only the supplied figures', async () => {
  const budgetSnapshot = { totalBudget: 1_000, totalSpent: 612.5, percentUsed: 61.3, daysRemainingInPeriod: 16 };
  for (const language of ['en', 'es']) {
    const invented = answer({ summary: 'You spent $4,321', fullSummary: 'x', suggestions: [] });
    const { gateway } = scripted([invented, invented]);
    const out = await new DailyFinancialAnalyzer(gateway, stepRepo).analyze(dailyContext({ budgetSnapshot, language }));
    assert.doesNotMatch(out.summary + out.fullSummary, /4,321/);
    assert.match(out.fullSummary, /\$12\.00/);
    assert.deepEqual(unsuppliedFigures(out.fullSummary, { budgetSnapshot, spent: 12, income: 0 }), []);

    const note = answer({ note: 'Gastaste 4,321' });
    const month = scripted([note, note]);
    const monthly = await new MonthlyFinancialAnalyzer(month.gateway, stepRepo).analyze({
      userId: 'tenant-a', year: 2026, month: 7, currency: 'DOP', language,
      dailyCount: 0, dailySummaries: [], totals: { income: 2_000, expenses: 612.5, net: 1_387.5 }, balance: 500,
      budgetSnapshot, categories: [{ category: 'food', total: 400, previousTotal: 200 }],
      priorMonthNote: null, sourceHash: 'h', existing: null, promptVersion: 3,
    });
    assert.match(monthly.note, /RD\$612\.50/);
    assert.match(monthly.note, /61\.3%/);
    assert.ok(monthly.note.length <= 480);
    assert.doesNotMatch(monthly.note, /4,321/);
  }
});

test('a busy day is represented by its 40 largest transactions, and the count left out', () => {
  const transactions = Array.from({ length: 60 }, (_, i) => ({ ...dailyContext().transactions[0], amount: i + 1 }));
  const facts = dailyFacts(dailyContext({ transactions, totals: { income: 0, expenses: 1_830, net: -1_830 } }));
  assert.equal(facts.transactions.length, 40);
  assert.equal(facts.transactions[0].amount, 60);
  assert.equal(facts.transactionsLeftOut, 20);
  assert.deepEqual(facts.categories, [{ category: 'Food', total: 1_830, percent: 100 }]);
});
