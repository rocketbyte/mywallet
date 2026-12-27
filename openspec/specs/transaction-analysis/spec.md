# Transaction Analysis

## Purpose
AI-generated financial reports per tenant: a daily check-in over yesterday's
transactions and a monthly review note, produced by scheduled Temporal
workflows and exposed through read APIs. (Capability spec created by the
2026-07-16 archive of make-analysis-tool-driven-and-localized; earlier
requirements still live in the add-daily-financial-analysis-schedule,
add-monthly-financial-note, and improve-monthly-note-accuracy changes and
merge here when those archive.)

## Requirements

### Requirement: Analysis output language follows the tenant's preference
All AI-generated analysis text — daily summary, full summary, suggestion titles
and bodies, and the monthly note — MUST be written in the tenant's configured
language (`User.language`), defaulting to English when unset. Deterministic
strings that are produced without an AI call (the empty-day result, failure
placeholders) MUST be localized the same way. Every persisted analysis row
MUST record the language its text was written in.

#### Scenario: Spanish tenant gets a Spanish report
- **Given** a tenant whose `User.language` is `es`
- **When** the daily analysis workflow completes
- **Then** `summary`, `fullSummary`, and all suggestions are written in Spanish
- **And** the persisted row records `language: "es"`

#### Scenario: Unset language defaults to English
- **Given** a tenant whose user document has no `language` value
- **When** any analysis runs
- **Then** the report is written in English and the row records `language: "en"`

#### Scenario: Empty day is localized without an AI call
- **Given** a Spanish-language tenant with no transactions yesterday
- **When** the daily analysis runs
- **Then** the deterministic empty-day summary is written in Spanish
- **And** no AI call is made

#### Scenario: Language switch refreshes the monthly note
- **Given** a tenant with a `ready` monthly note written in English
- **And** the tenant changes their language to `es`
- **When** the monthly note workflow next runs
- **Then** the unchanged-inputs skip does NOT apply and the note is regenerated
  in Spanish

### Requirement: Tool-driven data retrieval during analysis
During the analyze step, the model MUST be able to request additional data
through a bounded set of read-only tools instead of relying only on the
pre-aggregated context. Every tool MUST be scoped server-side to the tenant
being analyzed — tool arguments MUST NOT be able to select a different tenant.
The number of tool rounds per analysis MUST be bounded. Executed tool calls
MUST be recorded on the persisted row's model metadata for observability.

#### Scenario: Model drills into an anomaly
- **Given** a daily analysis where one transaction is unusually large
- **When** the model requests that merchant's recent charge history via a tool
- **Then** the tool returns only rows belonging to the analyzed tenant
- **And** the analysis proceeds with the extra context

#### Scenario: Tenant scoping cannot be overridden
- **Given** an analysis running for tenant A
- **When** a tool call's arguments attempt to reference another tenant
- **Then** the tool executes for tenant A regardless (tenant identity is never
  taken from model output)

#### Scenario: Tool rounds are bounded
- **Given** a model that keeps requesting more tool calls
- **When** the configured maximum number of tool rounds is reached
- **Then** the model is required to produce its final answer with the data it has

#### Scenario: Monthly toolset excludes raw transactions
- **Given** a monthly note analysis
- **When** the model requests data via tools
- **Then** only daily summaries, budget snapshots, and pre-aggregated totals
  are available — no tool returns raw transaction rows

### Requirement: Graceful fallback when tools are unavailable
When the active model or provider does not support tool calling, the analyze
step MUST fall back to the single-shot pre-aggregated-context path and still
produce a valid, localized report.

#### Scenario: Fallback model without tool support
- **Given** the AI gateway has failed over to a model that rejects tool calls
- **When** a daily analysis runs
- **Then** the analysis completes using only the pre-aggregated context
- **And** the report is still written in the tenant's language

### Requirement: Durable retries are preserved with tool use
The analyze step, including its tool loop, MUST remain a single Temporal
activity governed by the existing analysis retry policy and heartbeat
liveness. A retried analyze attempt MUST restart its tool loop cleanly with no
partial state persisted from the failed attempt.

#### Scenario: Worker dies mid tool-loop
- **Given** an analyze activity that has executed two tool calls
- **When** the worker crashes before the model produces its final answer
- **Then** Temporal retries the activity per the existing retry policy
- **And** the retry starts a fresh tool loop
- **And** no partial analysis row was persisted by the failed attempt

### Requirement: Analyzers are injectable strategies
Each analysis kind (daily, monthly) MUST be implemented as an interchangeable
analyzer behind a single analyzer contract, selected by kind at runtime.
Registering an additional analyzer kind MUST NOT require changes to existing
workflow orchestration or to other analyzers.

#### Scenario: Daily and monthly are two strategies of one contract
- **Given** the daily and monthly analysis workflows
- **When** each reaches its analyze step
- **Then** each resolves its analyzer by kind from the same registry and
  invokes the same contract

#### Scenario: A new analyzer kind plugs in
- **Given** a new analyzer implementing the contract registered under a new kind
- **When** a workflow requests that kind
- **Then** it runs without modifications to existing workflows or analyzers

### Requirement: Daily report follows the daily check-in methodology
The daily analysis MUST review yesterday's transactions the way a daily money
check-in does: flag anomalies (unrecognized merchants, potential duplicates,
amounts unusual against the tenant's history), tally the day's spending by
category, and state budget pace (budget used versus month elapsed, days
remaining) when a budget exists. It remains a short habit-support note, not a
monthly report.

#### Scenario: Duplicate charge is flagged
- **Given** yesterday contains two identical charges from the same merchant
  minutes apart
- **When** the daily analysis runs
- **Then** the report flags the possible duplicate for the user to verify

#### Scenario: Budget pace is stated
- **Given** a tenant with a current-month budget 80% consumed on day 15
- **When** the daily analysis runs
- **Then** the report states the pace imbalance and the days remaining

### Requirement: Monthly report follows the monthly review methodology
The monthly note MUST reflect a recognized monthly financial review: net cash
flow (income minus expenses), budget variance with the largest category
overspends called out, savings rate against the ~20% guideline as a soft
benchmark, notable fixed-versus-variable or irregular expenses, and
month-over-month trend when prior data exists — ending in a small number
(at most four) of concrete, category-targeted recommendations. All numeric
figures MUST come from backend-computed aggregates, never model arithmetic.

#### Scenario: Negative cash flow is called out
- **Given** a month where expenses exceed income
- **When** the monthly note is generated
- **Then** the note states the negative net cash flow and targets the largest
  overspent categories in its recommendations

#### Scenario: Numbers are deterministic
- **Given** any monthly note
- **When** it cites totals, variances, or rates
- **Then** those figures match the backend-computed aggregates supplied to the
  model
