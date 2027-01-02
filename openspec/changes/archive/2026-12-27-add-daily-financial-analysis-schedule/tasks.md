# Tasks — add-daily-financial-analysis-schedule

## Implementation
- [x] Add a `TransactionAnalysis` Mongoose model (collection `transaction_analyses`) with fields: `userId`, `analysisDate` (the calendar day analysed, in tenant timezone), `currency`, `inputs` (`{ transactionCount, totals: { income, expenses, net }, balance, budgetSnapshot: { totalBudget, totalSpent, percentUsed, daysRemainingInPeriod } }`), `summary` (≤200 chars, used by dashboard cell), `fullSummary` (markdown, full narrative), `suggestions: [{ id, title, body, urgency ∈ {info, warn, urgent}, category? }]`, `modelMeta: { model, promptVersion, tokensIn, tokensOut }`, `status ∈ {ready, failed}`, `failureReason?`, `generatedAt`. Index on `(userId, analysisDate)` unique and `(userId, generatedAt desc)`.
- [x] Seed a new `analyze_day` pipeline step in `scripts/seed-pipeline-steps.ts` (system prompt + user prompt template + default model/temperature/maxTokens). The user-prompt template MUST accept variables for yesterday's transactions, balance, budget snapshot, days remaining, and a `priorSummaries` block.
- [x] Implement `aggregateDailyContext(userId, analysisDate)` activity: pull yesterday's transactions for the user, current balance, current-month budget snapshot including `daysRemainingInPeriod` (end-of-month minus today), and the last 7 `summary` strings from prior `TransactionAnalysis` rows for this user. Return a typed context object.
- [x] Implement `analyzeDailyContext` activity: load the `analyze_day` step prompt, render with the context (including `priorSummaries`), call the AI gateway, coerce response into `{ summary, fullSummary, suggestions[] }`. Reject malformed payloads.
- [x] Implement `persistDailyAnalysis` activity: upsert one `TransactionAnalysis` row keyed by `(userId, analysisDate)` so re-runs for the same day overwrite rather than duplicate.
- [x] Implement `dailyTransactionAnalysisWorkflow(userId, analysisDate)` calling the three activities with retry policies + heartbeats on the AI step.
- [x] Implement `seedDailyAnalysisSchedules` boot routine: register/update one Temporal Schedule per active tenant with cron `0 4 * * *` in tenant timezone, action = start workflow with `analysisDate = yesterday in tenant tz`. Idempotent on reseed.
- [x] Lazy schedule registration on the analysis endpoints (`GET /api/analyses/latest` and `POST /api/analyses/run`). Idempotent helper in `services/analysis-schedule.service.ts`; fire-and-forget so it never blocks the response. Replaces the originally-proposed tenant create/deactivate hook (kept off the auth path by design). Deletion path is a no-op until a tenant-delete endpoint exists.
- [x] Add controllers + routes: `GET /api/analyses` (list, paged), `GET /api/analyses/latest` (204 when none), `GET /api/analyses/:id` (404 cross-tenant). Scope by `authUid`. All response field names camelCase.
- [x] Add `POST /api/analyses/run` (owner/admin only) to start the workflow on demand for an optional `analysisDate` (defaults to yesterday). Same workflow code path.

## Tests
- [ ] Unit test for `aggregateDailyContext` against a Mongo fixture: confirms only yesterday's transactions are included, budget snapshot has the right `daysRemainingInPeriod`, and prior-summary list is bounded at 7.
- [ ] Unit test for `persistDailyAnalysis` proving the `(userId, analysisDate)` unique index makes re-runs idempotent.
- [ ] Integration test: trigger the workflow once against a Temporal test env, assert exactly one row with both `summary` and `fullSummary` populated.
- [ ] API tests for the GET endpoints: pagination correct, `/latest` returns 204 when empty and a populated row otherwise, cross-tenant id returns 404.

## Cross-repo handoff
- [ ] Backend deploy + at least one nightly cycle (or a manual `POST /api/analyses/run`) MUST land before mintly-app's side merges, so the SUGGESTIONS cell has real data to render.
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
