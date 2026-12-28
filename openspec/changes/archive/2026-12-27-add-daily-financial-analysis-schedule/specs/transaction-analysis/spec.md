# Transaction Analysis — Delta

## ADDED Requirements

### Requirement: Entity shape
A `TransactionAnalysis` (collection `transaction_analyses`) MUST contain:
`{ id, userId, analysisDate, currency, inputs: { transactionCount, totals: { income, expenses, net }, balance, budgetSnapshot: { totalBudget, totalSpent, percentUsed, daysRemainingInPeriod } }, summary, fullSummary, suggestions: [{ id, title, body, urgency ∈ {info, warn, urgent}, category? }], modelMeta: { model, promptVersion, tokensIn, tokensOut }, status ∈ {ready, failed}, failureReason?, generatedAt }`.

`summary` MUST be a short, plain-text string at most 200 characters — it is the value the dashboard's SUGGESTIONS cell renders. `fullSummary` MUST be a longer narrative (markdown allowed) shown only on the detail screen. `(userId, analysisDate)` MUST be a unique index so re-runs for the same day overwrite rather than duplicate.

#### Scenario: Re-run overwrites instead of duplicating
- **Given** a `TransactionAnalysis` already exists for `(U1, 2026-05-28)`
- **When** the workflow runs again for the same user and date
- **Then** the existing row is updated in place and no second row is created

### Requirement: Daily per-tenant analysis schedule
The system MUST register exactly one Temporal Schedule per active tenant running `dailyTransactionAnalysisWorkflow(userId, analysisDate)` at `04:00` in the tenant's configured timezone, expressed as cron `0 4 * * *`. The `analysisDate` argument MUST be the prior calendar day in the tenant's timezone. Tenant creation MUST create the Schedule; deactivation/deletion MUST remove it. The worker's `seedDailyAnalysisSchedules` boot routine MUST be idempotent.

#### Scenario: 04:00 Santo Domingo fires for yesterday
- **Given** tenant `T1` with timezone `America/Santo_Domingo`, on the morning of 2026-05-29
- **When** the Schedule fires at 04:00 local
- **Then** the workflow is started with `userId: T1, analysisDate: 2026-05-28`

#### Scenario: Worker reboot does not re-fire
- **Given** Schedules already exist for tenants T1 and T2
- **When** the worker restarts and runs `seedDailyAnalysisSchedules`
- **Then** the Schedules are updated in place if needed and no workflow executions fire as a side-effect

### Requirement: Three-step workflow
`dailyTransactionAnalysisWorkflow` MUST execute exactly three Temporal activities in order, each separately retryable:

1. `aggregateDailyContext` — read-only DB pull of yesterday's transactions, current balance, current-month budget snapshot, and the last 7 short summaries from prior analyses for this user.
2. `analyzeDailyContext` — single AI call through the gateway using the `analyze_day` pipeline-step prompt; produces `{ summary, fullSummary, suggestions[] }`.
3. `persistDailyAnalysis` — upsert the `TransactionAnalysis` row keyed by `(userId, analysisDate)`.

Step 2 MUST emit heartbeats while the AI call is in flight so Temporal can detect a hung worker promptly.

#### Scenario: AI step heartbeats keep Temporal informed
- **Given** the AI gateway takes 90 seconds to respond
- **When** `analyzeDailyContext` is running
- **Then** the activity emits at least one heartbeat well before its `heartbeatTimeout` so the run is not declared lost

### Requirement: Window is yesterday only
`aggregateDailyContext` MUST return transactions whose `transactionDate` falls within the calendar day `analysisDate` in the tenant's timezone (00:00 inclusive to 24:00 exclusive). Transactions outside that window MUST NOT be included in the aggregation, regardless of when they were stored.

#### Scenario: Late-arriving transaction for a prior day is excluded from today's window
- **Given** today is 2026-05-29 and a transaction stored at 2026-05-29 03:00 has `transactionDate: 2026-05-27`
- **When** the 04:00 workflow runs with `analysisDate: 2026-05-28`
- **Then** the late-arriving 2026-05-27 transaction is NOT included in the day's aggregation

### Requirement: Budget snapshot with days remaining
`aggregateDailyContext` MUST include a `budgetSnapshot`:
`{ totalBudget, totalSpent, percentUsed, daysRemainingInPeriod }` where `daysRemainingInPeriod` is the number of full calendar days between `analysisDate` (exclusive) and the last day of the current calendar month (inclusive), in the tenant's timezone. When no budget exists for the current month, `budgetSnapshot` MUST be `null` rather than omitted, and the analysis MUST still proceed.

#### Scenario: Mid-month days remaining
- **Given** today's `analysisDate` is 2026-05-15 and the tenant's current-month budget exists
- **When** aggregation runs
- **Then** `daysRemainingInPeriod` is `16` (May 16–31)

#### Scenario: No budget configured
- **Given** the user never set a current-month budget
- **When** aggregation runs
- **Then** `budgetSnapshot` is `null` and the workflow still proceeds to the analyze step

### Requirement: History as compact context
`aggregateDailyContext` MUST also return `priorSummaries`: the last 7 `summary` strings from this user's prior `TransactionAnalysis` rows, ordered oldest-first. The `analyze_day` step prompt MUST receive this list so the model can reason over multi-day trends without being given raw transaction history — the explicit motivation is to keep prompt tokens low while preserving longitudinal context. Older `fullSummary` content MUST NOT be sent to the model.

#### Scenario: Cold start with no history
- **Given** a tenant whose first nightly run is today
- **When** aggregation runs
- **Then** `priorSummaries` is an empty array and the prompt renders that block as empty

#### Scenario: History bounded at 7
- **Given** a tenant with 14 prior analyses
- **When** aggregation runs
- **Then** `priorSummaries` contains exactly the 7 most-recent short summaries

### Requirement: Pluggable analysis prompt
The analysis step MUST load its `systemPrompt`, `userPromptTemplate`, `model`, `temperature`, and `maxTokens` from the `PipelineStep` document keyed `analyze_day`. Updates through `PUT /api/pipeline/steps/analyze_day` MUST take effect on the next workflow run without redeploying.

#### Scenario: Prompt update takes effect on the next run
- **Given** an operator updates the `analyze_day` step's `userPromptTemplate` at 03:55
- **When** the 04:00 workflow fires
- **Then** the new template is loaded and used by `analyzeDailyContext`

### Requirement: Read API — list
`GET /api/analyses` MUST return the caller's analyses sorted by `analysisDate` descending. Supported filters: `from`, `to` (date range on `analysisDate`). Pagination: `limit` (default 30, max 100) and `offset`. Response: `{ analyses: [...], pagination: { total, limit, offset } }`. Analyses MUST be scoped to `authUid`.

#### Scenario: Paged list scoped to the caller
- **Given** the caller has 45 analyses spread over the last two months
- **When** they call `GET /api/analyses?limit=20&from=2026-05-01&to=2026-05-31`
- **Then** the response returns at most 20 May analyses sorted by `analysisDate` desc with `pagination.total` reflecting the May match count

### Requirement: Read API — latest
`GET /api/analyses/latest` MUST return the analysis with the most-recent `analysisDate` for the caller. When no analysis exists, the response MUST be HTTP 204 (No Content) so clients can distinguish "not yet generated" from "missing resource".

#### Scenario: Brand new tenant before first nightly run
- **Given** a tenant created two hours ago, before the next 04:00 boundary
- **When** they call `GET /api/analyses/latest`
- **Then** the response is HTTP 204 with no body

### Requirement: Read API — single
`GET /api/analyses/:id` MUST return the analysis if it belongs to the caller, else HTTP 404. Cross-tenant id leaks MUST return 404, not 403.

#### Scenario: Cross-tenant id is 404 not 403
- **Given** Tenant A's user knows Tenant B's analysis id
- **When** they call `GET /api/analyses/<B's id>`
- **Then** the response is HTTP 404, identical to an unknown id

### Requirement: Manual run for debugging
`POST /api/analyses/run` MUST start the workflow on demand for the authenticated user. The body MAY include `{ analysisDate }` (ISO date); when omitted the server MUST default to yesterday in the tenant's timezone. The endpoint MUST be restricted to roles `owner` or `admin`; others MUST receive HTTP 403. The response MUST include `{ workflowId, runId }`.

#### Scenario: Owner reruns for an explicit date
- **Given** an `owner` calling `POST /api/analyses/run` with `{ analysisDate: "2026-05-20" }`
- **When** the request is accepted
- **Then** a `dailyTransactionAnalysisWorkflow` starts with that user and date, the existing 2026-05-20 row (if any) is overwritten on persist, and the response contains `{ workflowId, runId }`

#### Scenario: Member is rejected
- **Given** an authenticated `member`
- **When** they call `POST /api/analyses/run`
- **Then** the response is HTTP 403

### Requirement: Failed runs are observable
If `analyzeDailyContext` exhausts retries, `persistDailyAnalysis` MUST still upsert a row with `status: "failed"`, a non-empty `failureReason`, and inputs populated, so the read API surfaces that today was attempted-but-failed rather than returning yesterday's report as if fresh.

#### Scenario: AI gateway outage
- **Given** the AI gateway is down and `analyzeDailyContext` exhausts its retry budget
- **When** the workflow terminates
- **Then** a `TransactionAnalysis` row exists for today with `status: "failed"`, `failureReason` populated, and `summary`/`fullSummary` empty; `GET /api/analyses/latest` returns it
