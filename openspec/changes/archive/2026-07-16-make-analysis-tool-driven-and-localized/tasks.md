# Tasks — make-analysis-tool-driven-and-localized

## 1. Gateway: tool-calling support
- [x] Add `chatWithTools(request)` to `AIGatewayInterface` (messages, tools
      schema, temperature/maxTokens) returning either `tool_calls` or a final
      message; keep `extractStructuredData` untouched.
- [x] Implement in the LiteLLM gateway; detect "provider/model rejects tools"
      errors and surface a typed `ToolsUnsupportedError` for the fallback path.
- [x] Unit tests: tool-call round-trip parse, unsupported-tools detection.

## 2. Analyzer strategy layer
- [x] Define `FinancialAnalyzerInterface` (`kind`, `analyze(context)`) and
      `AnalysisToolRegistry` (name → JSON schema + tenant-scoped handler) in
      the application layer.
- [x] Implement `DailyFinancialAnalyzer` and `MonthlyFinancialAnalyzer`:
      prompt rendering (incl. `{{language}}`), bounded tool loop (max 6
      rounds, heartbeat every round), output validation, single-shot fallback
      on `ToolsUnsupportedError`.
- [x] Register both in the tsyringe DI container behind a keyed registry;
      resolve by kind in the activities.
- [x] Daily toolset: `getTransactionsForDay`, `getPriorDailySummaries`,
      `getBudgetSnapshot`, `getMerchantHistory` — all read-only, userId closed
      over server-side.
- [x] Monthly toolset: `getDailySummariesForMonth`, `getBudgetSnapshot`,
      `getCategoryTotalsForMonth`, `getMonthTotals` — no raw transactions.
- [x] Unit tests: registry resolution, tool tenant-scoping (args cannot switch
      user), round bound, fallback path.

## 3. Localization
- [x] Read `User.language` in `aggregateDailyContext` / `aggregateMonthlyContext`
      and add `language` to both context types (default `en`).
- [x] Add the tiny `en`/`es` catalog for deterministic strings (empty-day
      summary/fullSummary, failure placeholder) and use it in the analyzers.
- [x] Add `language` to `TransactionAnalysis` (and monthly row) schema +
      persisted docs; expose it camelCase in the read APIs.
- [x] Include `language` (and analyzer/prompt version) in the monthly
      `sourceHash` inputs so a language switch regenerates the note.
- [x] Unit tests: es/en rendering of deterministic strings, sourceHash busts on
      language change.

## 4. Activities & workflows
- [x] Rewire `analyzeDailyContext` / `analyzeMonthlyContext` to resolve the
      analyzer by kind and delegate; keep activity timeouts, heartbeat, and
      `ANALYSIS_RETRY_POLICY` unchanged.
- [x] Record `modelMeta.toolCalls` (name, args, duration) on persisted rows.
- [x] Verify workflows need no code change beyond types (aggregate → analyze →
      persist unchanged).

## 5. Prompts (pipeline-config)
- [x] Update `scripts/seed-pipeline-steps.ts`: `analyze_day` gets the daily
      check-in methodology + language directive; `analyze_month` gets the
      monthly review methodology (net cash flow, budget variance, savings rate
      vs 50/30/20 soft benchmark, fixed/variable + irregulars, trend, ≤4
      recommendations) + language directive; bump step versions.
- [x] Keep the deterministic-numbers rule: prompts instruct the model to cite
      only supplied aggregates, never compute figures.

## 6. Verification & rollout
- [x] `npm run test:unit` green; rebuild `temporal-workflows` then
      `backend-apis` tsc (composite build gate).
- [x] Manual run of both workflows against a seeded `es` tenant: report in
      Spanish, toolCalls recorded, retries observable in Temporal UI.
      (Done 2026-07-16 by driving the daily and monthly activity chains
      end-to-end against the real LiteLLM gateway — groq/gpt-oss-120b, the
      prod model — with a scratch Mongo: Spanish daily check-in flagged a
      seeded duplicate charge, Spanish monthly note led with net cash flow,
      language persisted on both rows. Also exercised the degraded path with
      cf/llama-3.1-8b: the tool loop falls back to single-shot as designed;
      that model can't hold the JSON schema at all, which surfaces as a
      retryable failed row — expected for a non-JSON-tuned 8B model.)
- [x] Re-seed prompts in prod after deploy; confirm next scheduled runs pick
      up new versions. (Done 2026-07-16: deployed `dev-2cf75a0` + hotfix
      `b548edd`; prod seeded analyze_day v2 / analyze_month v5 — v5 raises
      maxTokens to 2500 after a 31-summary month starved gpt-oss's visible
      output at 900. Live prod runs verified: daily row in Spanish with 4×
      getMerchantHistory tool calls; monthly note in Spanish citing category
      totals from getCategoryTotalsForMonth + getMonthTotals.)
- [x] Tick tasks, then archive via `node scripts/openspec-sync.mjs archive
      make-analysis-tool-driven-and-localized` (solo change — no sibling).
