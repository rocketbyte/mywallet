# Email Processing Workflow

## Purpose
Take a batch of inbound emails — discovered either by Gmail sync or an explicit search query — and run each one through the transaction extraction pipeline, persisting raw email metadata and aggregating per-batch results.

## Requirements

### Requirement: Two trigger modes
The `emailProcessingWorkflow` MUST accept either `{ userId, emailIds: [...] }` (sync path) or `{ userId, searchQuery, maxResults?, afterDate? }` (search path). Exactly one MUST be provided; if neither is provided, the workflow MUST return an empty result without error.

#### Scenario: Sync path
- **Given** Gmail sync has produced ids `[M1, M2]` for user U
- **When** the workflow is started with `{ userId: "U", emailIds: ["M1","M2"] }`
- **Then** the workflow loads those emails from MongoDB without re-fetching from Gmail

#### Scenario: Search path
- **Given** a manual trigger via `POST /api/workflows/email-processing`
- **When** the workflow is started with `{ userId: "U", searchQuery: "from:bank" }`
- **Then** the workflow calls Gmail to fetch matching messages, then proceeds

### Requirement: Raw email persistence
On the search path, before the pipeline runs, the workflow MUST persist each fetched email via `saveEmail` so a durable copy exists regardless of pipeline outcome. On the sync path the email row already exists, so re-saving MUST be skipped.

#### Scenario: New email in search path
- **Given** a message returned by Gmail search that has not been saved
- **When** `saveEmail` is invoked
- **Then** a new `Email` row exists with `userId`, raw body, snippet, and `fetchedBy: <workflowId>`

### Requirement: Child workflow per email
For each email, the workflow MUST start `transactionPipelineWorkflow` as a child workflow with workflow id `pipeline-<gmailMessageId>`. Each child MUST be independently durable so a failure in one email does not block the others.

#### Scenario: One email fails extraction
- **Given** a batch of 5 emails where the 3rd raises an error in extraction
- **When** the workflow finishes the batch
- **Then** the result reports `processedCount: 4, failedCount: 1` and the 4 successful transactions are stored

### Requirement: Mark Gmail messages as processed
When the pipeline returns status `stored`, the workflow MUST mark the corresponding Gmail message as processed (e.g., applying a label) via `markEmailAsProcessed`. When the status is `ignored` or `failed`, the message MUST NOT be marked as processed.

#### Scenario: Successful classification + extraction + store
- **Given** a transaction email that the pipeline returns as `stored`
- **When** the workflow finalizes that email
- **Then** `markEmailAsProcessed` runs against Gmail and the email is excluded from future ingestion

### Requirement: Per-batch result envelope
The workflow MUST return `{ totalEmails, processedCount, failedCount, transactions: [...], errors: [{ emailId, error }] }` so callers can inspect a batch outcome via `GET /api/workflows/:id`.

### Requirement: Rate-limit safe
The workflow MUST insert a small inter-email sleep (default 100ms) between iterations to avoid hammering downstream APIs (Gmail, AI gateway, Mongo) during large batches.

### Requirement: Error capture without crashing the batch
Any failure inside the per-email loop MUST be caught, recorded on the email row via `updateEmailProcessing` (with `processingError`), pushed onto `result.errors`, and incremented in `failedCount`. The loop MUST continue to the next email.

#### Scenario: Pipeline throws on email 2 of 3
- **Given** emails E1, E2, E3 where E2's pipeline throws
- **When** the workflow processes all three
- **Then** E1 and E3 are processed normally, `result.errors` has one entry for E2, and `result.failedCount === 1`
