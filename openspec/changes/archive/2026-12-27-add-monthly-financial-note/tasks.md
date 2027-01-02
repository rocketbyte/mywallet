# Tasks — add-monthly-financial-note

## Implementation
- [x] Add a `MonthlyAnalysis` Mongoose model (collection `monthly_analyses`) with fields: `userId`, `year`, `month` (1–12), `currency`, `inputs` (`{ dailyCount, totals: { income, expenses, net }, balance, budgetSnapshot: { totalBudget, totalSpent, percentUsed, daysRemainingInPeriod } | null, sourceHash }`), `note` (≤320 chars), `modelMeta: { model, promptVersion, tokensIn, tokensOut }`, `status ∈ {ready, failed}`, `failureReason?`, `generatedAt`. Unique index on `(userId, year, month)`; index on `(userId, year desc, month desc)`. — `packages/temporal-workflows/src/models/monthly-analysis.model.ts`
- [x] Seed a new `analyze_month` pipeline step in `scripts/seed-pipeline-steps.ts` (system prompt + user-prompt template + low `maxTokens` = 180). The template accepts the ordered daily summaries, the numeric block (totals, balance, budget snapshot, days remaining), and a single `prior_month_note`. The prompt instructs the model to return exactly `{ note }` as one short paragraph.
- [x] Implement `aggregateMonthlyContext(userId, year, month)` activity: month `totals` by DB aggregation over the calendar-month window, current `balance`, current-month `budgetSnapshot` incl. `daysRemainingInPeriod` (null when no budget), the month's daily `TransactionAnalysis.summary` strings oldest-first (bounded), the prior month's `note` (or null), a stable `sourceHash`, and the existing row (for the skip guard). — `monthly-analysis.activities.ts`
- [x] Implement `analyzeMonthlyContext` activity: load the `analyze_month` step prompt, render with the context, single AI call, coerce to `{ note }`, truncate to ≤320 on a word boundary, reject empty note. Heartbeats during the call.
- [x] Implement the skip-when-unchanged guard in `monthlyFinancialNoteWorkflow`: the aggregate activity returns the existing row's `(status, sourceHash)`; the workflow returns `status: "skipped"` without calling the AI step when it is `ready` and the hash matches.
- [x] Implement `persistMonthlyAnalysis` activity: upsert one `MonthlyAnalysis` row keyed by `(userId, year, month)` (including the `failed`-status path with empty `note`).
- [x] Implement `monthlyFinancialNoteWorkflow(userId, year, month)` calling the activities in order with retry policies + heartbeats on the AI step. Registered in `workflows/index.ts`; activities registered in `activities.index.ts`.
- [x] Register the per-tenant monthly Schedule **together with the daily one** (cron `10 4 * * *` — 10 min after the daily `0 4 * * *`, current month at fire time): `ensureDailyAnalysisSchedule` also calls `ensureMonthlyNoteSchedule`, and `scripts/seed-daily-analysis-schedules.ts` upserts both per tenant. The analysis endpoints ensure the pair via the single `ensureDailyAnalysisScheduleDetached`, off the auth path. Idempotent.
- [x] Add controllers + routes: `GET /api/analyses/monthly/latest` (204 when none), `GET /api/analyses/monthly?year&month` (204 when none, 400 on bad params), `POST /api/analyses/monthly/run` (owner-only, 403 otherwise; defaults to current month). Scoped by data owner; camelCase responses. Monthly routes registered before the `/:id` catch-all.

## Tests
- [x] Unit test for `aggregateMonthlyContext` (mongodb-memory-server): only the target month's transactions feed `totals`, daily summaries bounded to the month and oldest-first, `budgetSnapshot`/`priorMonthNote` resolution, `sourceHash` stable for equal inputs, existing-row detection, current-month default.
- [x] Unit test proving the skip basis: identical inputs ⇒ identical `sourceHash` and the existing row is detected with matching hash (workflow then skips).
- [x] Unit test for `analyzeMonthlyContext` coercion: oversized note truncated to ≤320 on a word boundary; empty note rejected.
- [x] Unit test for `persistMonthlyAnalysis`: upsert idempotency (no duplicate row) and the failed-status path with empty note.
- [x] Integration test (`monthly-note.integration.test.ts`): drives the three activities in the workflow's exact order (incl. the extracted, unit-tested `shouldSkipMonthlyNote` guard) against mongodb-memory-server with a call-counting AI stub — first run writes a ready note (1 AI call), unchanged rerun skips (0 additional calls, row untouched), new daily summary recomputes (2nd call), AI failure persists a failed row. Full Temporal-test-env run still optional (`@temporalio/testing` not installed); this exercises everything but Temporal's orchestration glue.
- [x] API/controller + service tests (`monthly-analysis.api.test.ts`): controller validation via mock req/res — `getMonthly` 400 (out-of-range/missing), `runMonthly` 403 (non-owner) and 400 (owner, bad month); plus `MonthlyAnalysisService` read contract against mongodb-memory-server (`getLatest` ordering + null, `getByMonth` hit/miss, cross-tenant scoping).

Run all backend tests: `npm run test:unit` (26 tests).

## Cross-repo handoff
- [ ] `add-daily-financial-analysis-schedule` archived/applied before this change (provides `TransactionAnalysis` + `analyze_day`).
- [ ] Backend deploy + at least one cycle (or a manual `POST /api/analyses/monthly/run`) MUST land before mintly-app's side merges, so the MONTHLY NOTE card has real data to render.
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
