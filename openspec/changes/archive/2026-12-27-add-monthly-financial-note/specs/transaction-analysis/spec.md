# Transaction Analysis — Delta

## ADDED Requirements

### Requirement: Monthly note entity
A `MonthlyAnalysis` (collection `monthly_analyses`) MUST contain:
`{ id, userId, year, month, currency, inputs: { dailyCount, totals: { income, expenses, net }, balance, budgetSnapshot: { totalBudget, totalSpent, percentUsed, daysRemainingInPeriod } | null, sourceHash }, note, modelMeta: { model, promptVersion, tokensIn, tokensOut }, status ∈ {ready, failed}, failureReason?, generatedAt }`.

`month` MUST be the 1-based calendar month (1–12). `note` MUST be a short plain-markdown string at most 320 characters — it is the value the dashboard's MONTHLY NOTE card renders, and it is the only narrative field the entity holds. `(userId, year, month)` MUST be a unique index so re-runs for the same month overwrite rather than duplicate. The entity MUST NOT store raw transactions, daily `fullSummary` text, or suggestion bodies.

#### Scenario: Re-run overwrites instead of duplicating
- **Given** a `MonthlyAnalysis` already exists for `(U1, 2026, 5)`
- **When** the workflow runs again for the same user and month
- **Then** the existing row is updated in place and no second row is created

### Requirement: Note is derived from daily summaries, never raw transactions
The `note` MUST be generated solely from compact text the system already produced: (a) the month's daily `TransactionAnalysis.summary` strings, (b) a single pre-computed numeric block (`totals`, `balance`, `budgetSnapshot`), and (c) at most one prior-month `note` for month-over-month context. The AI step MUST NOT receive raw transactions, daily `fullSummary` text, daily suggestion bodies, or more than one prior month's note. The numeric block MUST be computed by database aggregation, never by the model — the model's entire input is short text.

#### Scenario: AI input excludes raw transaction history
- **Given** the analysed month contains 800 transactions across 30 daily analyses
- **When** `analyzeMonthlyContext` builds its prompt
- **Then** the prompt contains at most the 30 daily `summary` strings, the single numeric block, and at most one prior-month `note`, and contains no raw transaction rows or daily `fullSummary` text

### Requirement: Skip the AI call when inputs are unchanged
`inputs.sourceHash` MUST be a stable hash over the ordered daily summaries and the numeric totals block. When a `MonthlyAnalysis` row already exists for `(userId, year, month)` with `status: "ready"` and a `sourceHash` equal to the freshly aggregated hash, the workflow MUST NOT call the AI gateway and MUST leave the existing row unchanged, so the run spends zero tokens. When the hash differs, the workflow MUST recompute the note.

#### Scenario: Unchanged month spends no tokens
- **Given** a `ready` `MonthlyAnalysis` for `(U1, 2026, 5)` whose `sourceHash` matches today's aggregation
- **When** the 04:30 workflow fires again
- **Then** the AI gateway is not called, no row is rewritten, and `modelMeta.tokensIn`/`tokensOut` for that month are unchanged

#### Scenario: New daily summary triggers a recompute
- **Given** the same month after the daily analysis adds one new day's `summary`
- **When** the workflow fires
- **Then** the aggregated `sourceHash` differs, the AI gateway is called once, and the `note` is rewritten

### Requirement: Bounded single-field output
The `analyze_month` step MUST produce exactly one field, `{ note }`, and its configured `maxTokens` MUST be low enough to enforce a short paragraph. v1 MUST NOT produce a long-form summary, a suggestion list, or a per-category breakdown from the model. A `note` longer than 320 characters MUST be truncated on a word boundary before persisting; a response containing extra fields MUST be rejected as malformed.

#### Scenario: Oversized note is truncated
- **Given** the model returns a `note` of 500 characters
- **When** `analyzeMonthlyContext` coerces the response
- **Then** the persisted `note` is at most 320 characters, truncated on a word boundary

### Requirement: Monthly note schedule is created with, and runs after, the daily analysis schedule
The monthly note Schedule MUST be registered together with the daily analysis Schedule for a tenant — registering the daily analysis Schedule MUST also register the monthly note Schedule, so a tenant never has one without the other. The monthly Schedule MUST run `monthlyFinancialNoteWorkflow(userId, year, month)` daily at `04:10` in the tenant's configured timezone, expressed as cron `10 4 * * *` — 10 minutes after the daily analysis at `04:00` (`0 4 * * *`) so that day's summary is already written before the rollup reads it. The `year` and `month` arguments MUST be the current calendar month in the tenant's timezone at fire time. Registration MUST be idempotent.

#### Scenario: Registering the daily schedule also registers the monthly note schedule
- **Given** tenant `T1` has no analysis Schedules yet
- **When** the daily analysis Schedule is registered for `T1` (via the lazy endpoint path or the seed routine)
- **Then** a monthly note Schedule for `T1` is registered in the same operation, with cron `10 4 * * *`

#### Scenario: 04:10 fire targets the current month
- **Given** tenant `T1` with timezone `America/Santo_Domingo`, on the morning of 2026-05-14
- **When** the monthly Schedule fires at 04:10 local (10 minutes after the 04:00 daily analysis)
- **Then** the workflow is started with `userId: T1, year: 2026, month: 5`

#### Scenario: Reseed does not re-fire
- **Given** the daily + monthly Schedules already exist for tenants T1 and T2
- **When** the seed routine runs again
- **Then** the Schedules are updated in place if needed and no workflow executions fire as a side-effect

### Requirement: Three-step workflow
`monthlyFinancialNoteWorkflow` MUST execute the following Temporal activities in order, each separately retryable:

1. `aggregateMonthlyContext` — read-only DB work: compute the month's numeric totals, current balance, and budget snapshot; collect the month's daily `summary` strings; load the prior-month `note`; compute `sourceHash`.
2. `analyzeMonthlyContext` — at most one AI call through the gateway using the `analyze_month` pipeline-step prompt; produces `{ note }`. This step MUST be skipped entirely when the skip-when-unchanged rule applies.
3. `persistMonthlyAnalysis` — upsert the `MonthlyAnalysis` row keyed by `(userId, year, month)`.

Step 2, when it runs, MUST emit heartbeats while the AI call is in flight so Temporal can detect a hung worker promptly.

#### Scenario: AI step heartbeats keep Temporal informed
- **Given** the AI gateway takes 90 seconds to respond
- **When** `analyzeMonthlyContext` is running
- **Then** the activity emits at least one heartbeat well before its `heartbeatTimeout` so the run is not declared lost

### Requirement: Aggregation window is the calendar month
`aggregateMonthlyContext` MUST compute `totals` from transactions whose `transactionDate` falls within `[first day of month 00:00, first day of next month 00:00)` in the tenant's timezone, and MUST collect daily summaries from `TransactionAnalysis` rows whose `analysisDate` falls within that same window, ordered oldest-first. `budgetSnapshot` MUST follow the same shape and `daysRemainingInPeriod` semantics as the daily analysis, and MUST be `null` (not omitted) when no budget exists for the month, with the workflow still proceeding. `priorMonthNote` MUST be the immediately preceding month's `note` for this user, or `null` when none exists.

#### Scenario: Only the target month is aggregated
- **Given** today is 2026-05-20 and a transaction has `transactionDate: 2026-04-30`
- **When** aggregation runs for `(2026, 5)`
- **Then** the April transaction is excluded from `totals` and the April daily summaries are excluded from the daily-summary list

#### Scenario: First-ever month has no prior context
- **Given** a tenant whose first month is being analysed
- **When** aggregation runs
- **Then** `priorMonthNote` is `null` and the prompt renders that block as empty

### Requirement: Pluggable monthly prompt
The analysis step MUST load its `systemPrompt`, `userPromptTemplate`, `model`, `temperature`, and `maxTokens` from the `PipelineStep` document keyed `analyze_month`. Updates through `PUT /api/pipeline/steps/analyze_month` MUST take effect on the next workflow run without redeploying.

#### Scenario: Prompt update takes effect on the next run
- **Given** an operator updates the `analyze_month` step's `userPromptTemplate`
- **When** the next 04:30 workflow fires for a changed month
- **Then** the new template is loaded and used by `analyzeMonthlyContext`

### Requirement: Read API — latest monthly note
`GET /api/analyses/monthly/latest` MUST return the `MonthlyAnalysis` with the most-recent `(year, month)` for the caller, wrapped as `{ analysis }`. When no monthly note exists, the response MUST be HTTP 204 (No Content) so clients can distinguish "not yet generated" from "missing resource". The result MUST be scoped to `authUid` and all field names MUST be camelCase.

#### Scenario: Brand new tenant before first run
- **Given** a tenant created an hour ago, before the next 04:30 boundary
- **When** they call `GET /api/analyses/monthly/latest`
- **Then** the response is HTTP 204 with no body

### Requirement: Read API — specific month
`GET /api/analyses/monthly?year=<y>&month=<m>` MUST return the caller's `MonthlyAnalysis` for that month wrapped as `{ analysis }`, or HTTP 204 when none exists for that month. A missing or out-of-range `year`/`month` (month not in 1–12) MUST return HTTP 400. Results MUST be scoped to `authUid`.

#### Scenario: Out-of-range month is rejected
- **Given** a caller requests `GET /api/analyses/monthly?year=2026&month=13`
- **When** the request is handled
- **Then** the response is HTTP 400

### Requirement: Manual run for debugging
`POST /api/analyses/monthly/run` MUST start the workflow on demand for the authenticated user. The body MAY include `{ year, month }`; when omitted the server MUST default to the current month in the tenant's timezone. The endpoint MUST be restricted to roles `owner` or `admin`; others MUST receive HTTP 403. The response MUST include `{ workflowId, runId }`. The skip-when-unchanged rule still applies, so a manual run on an unchanged month performs no AI call.

#### Scenario: Member is rejected
- **Given** an authenticated `member`
- **When** they call `POST /api/analyses/monthly/run`
- **Then** the response is HTTP 403

### Requirement: Failed runs are observable
If `analyzeMonthlyContext` exhausts its retries, `persistMonthlyAnalysis` MUST still upsert a row with `status: "failed"`, a non-empty `failureReason`, and `inputs` populated, with an empty `note`, so the read API surfaces that the month was attempted-but-failed rather than returning a stale note as if fresh.

#### Scenario: AI gateway outage
- **Given** the AI gateway is down and `analyzeMonthlyContext` exhausts its retry budget
- **When** the workflow terminates
- **Then** a `MonthlyAnalysis` row exists for the current month with `status: "failed"`, `failureReason` populated, and `note` empty; `GET /api/analyses/monthly/latest` returns it
