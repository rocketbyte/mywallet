# Transaction Pipeline

## Purpose
Turn one raw inbox email into one validated, deduplicated `Transaction` row using a three-step AI pipeline. Each step is a Temporal activity with its own retry policy so partial failures recover deterministically.
## Requirements
### Requirement: Three discrete, durable steps
The pipeline MUST execute exactly three steps in order, each as a separately retryable Temporal activity:

1. `classifyEmail` — decide whether the email is a bank transaction
2. `extractTransactionData` — extract structured fields (merchant, amount, currency, date, type, account, category)
3. `storeTransaction` — deduplicate and persist

A step MUST NOT be merged or skipped, even when the prior step is highly confident.

### Requirement: Dynamic prompts from `pipeline_steps`
Each step MUST load its system prompt, user-prompt template, model name, temperature, and max tokens from the `PipelineStep` document keyed by the step key (`classify`, `extract`, or `store`). Operators MUST be able to update prompts via the pipeline API without redeploying.

#### Scenario: Prompt change applied at runtime
- **Given** an operator updates the `extract` step's `userPromptTemplate` via `PUT /api/pipeline/steps/extract`
- **When** the next email is processed
- **Then** the new template is loaded and used by that activity

### Requirement: Classification gates extraction
Extraction MUST run only when classification returns `isTransaction: true` AND `confidence >= CLASSIFICATION_CONFIDENCE_THRESHOLD`. Otherwise the pipeline MUST short-circuit with status `ignored` and a `reason`.

#### Scenario: Newsletter that mentions a price
- **Given** an email about a sale at a merchant (not a personal bank transaction)
- **When** classification returns `{ isTransaction: false, reasoning: "...marketing..." }`
- **Then** the pipeline returns `{ status: "ignored", reason: "...marketing..." }` and no transaction is stored

#### Scenario: Borderline confidence
- **Given** classification returns `{ isTransaction: true, confidence: 0.4 }` and the threshold is 0.7
- **When** the pipeline evaluates the gate
- **Then** the pipeline short-circuits with `status: "ignored"` referencing the low confidence

### Requirement: Extraction produces a typed payload
Extraction MUST return a typed record with: `transactionDate`, `merchant`, `amount`, `currency`, `category`, `transactionType ∈ {debit, credit}`, `accountNumber` (last digits, if available), optional `subcategory`, `confidence`, and the raw model response. The activity MUST coerce string outputs from the model into typed fields and reject malformed payloads.

### Requirement: Deduplication on store
`storeTransaction` MUST reject duplicate writes for the same `(userId, emailId)`. When a duplicate is detected, the pipeline MUST return `{ status: "duplicate", reason: "..." }` and MUST NOT create another row.

#### Scenario: Replay of the same email after a worker crash
- **Given** a transaction was already stored for `emailId = M1`
- **When** the pipeline is replayed for `M1` (Temporal retry, manual rerun, etc.)
- **Then** no second row is created and the result is `{ status: "duplicate" }`

### Requirement: Output envelope
The pipeline MUST return `{ emailId, status, reason?, transactionId?, merchant?, amount?, currency?, classificationConfidence?, extractionConfidence? }` where `status ∈ { stored, ignored, duplicate, failed }`.

### Requirement: Heartbeats on long AI calls
The activities that call the AI gateway MUST emit heartbeats so Temporal can detect a hung worker promptly and reschedule, rather than waiting the full activity timeout.

### Requirement: Manual rerun via API
`POST /api/pipeline/run/:emailId` MUST start a `transactionPipelineWorkflow` for the named email under the authenticated user, regardless of whether prior runs succeeded. This is the canonical operator hook for debugging extraction issues.

#### Scenario: Operator reruns a misclassified email
- **Given** an email previously stored with the wrong category
- **When** the operator updates the `extract` prompt and calls `POST /api/pipeline/run/<emailId>`
- **Then** a fresh pipeline run executes against that email, dedup logic still applies, and the operator can verify the change

### Requirement: Fixed-expense inheritance on store
`storeTransaction` MUST flag a newly-extracted transaction (after the idempotency
and deduplication checks pass) as a fixed expense when the user's **previous
calendar month** (relative to the transaction's `transactionDate`) contains a
transaction with the same fixed-expense signature (same `category`, `amount`, and
normalised `merchant`) that is marked `isFixedExpense`. The lookup MUST be scoped
to the same tenant. This uses the same inheritance rule as manual create, so an
email-ingested recurring charge is flagged consistently with a manually-entered
one.

#### Scenario: Recurring email charge inherits the flag
- **Given** the user's May transactions include a "Netflix" 15.99 `subscriptions` transaction marked `isFixedExpense: true`
- **When** the pipeline stores a June "Netflix" 15.99 `subscriptions` transaction extracted from email
- **Then** the stored transaction has `isFixedExpense: true`

#### Scenario: Non-recurring charge is not flagged
- **Given** the user has no fixed transaction matching the new one's signature in the previous month
- **When** the pipeline stores the new transaction
- **Then** it is stored with `isFixedExpense: false`

#### Scenario: Inheritance does not change dedup/idempotency
- **Given** a store call that is a duplicate by `(userId, emailId)` or recent-amount rules
- **When** `storeTransaction` runs
- **Then** it still returns the duplicate result and does NOT create a row (the inheritance check only applies to genuinely new inserts)

