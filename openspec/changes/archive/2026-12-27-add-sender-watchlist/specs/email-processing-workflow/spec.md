# Email Processing Workflow — Delta

## ADDED Requirements

### Requirement: Sender gate before the AI pipeline
Before starting any per-email pipeline child workflow, the workflow MUST load
the tenant's sender watchlist exactly once (per batch, via an activity so the
list is recorded in workflow history) and MUST evaluate every email's `From`
sender against it using the watchlist matching rules (exact address or
domain/subdomain, case-insensitive). Only matching emails MAY be passed to the
AI pipeline. Non-matching emails MUST be skipped: no pipeline child workflow is
started and no AI provider is invoked for them.

A skipped email MUST be recorded on its email row (a skip annotation, with
`isProcessed` left `false` so it remains eligible for future reprocessing),
counted in a `skippedCount` field on the batch result envelope, and MUST NOT be
counted as failed nor marked as processed in Gmail.

When the tenant's watchlist is empty, every email in the batch MUST be skipped
— an unconfigured tenant sends nothing to the AI.

#### Scenario: Unrelated email never reaches the AI
- **Given** a tenant whose watchlist contains only `bancopopular.com.do`
- **When** the webhook delivers a newsletter from `news@substack.com` alongside a bank alert from `alertas@bancopopular.com.do`
- **Then** only the bank alert starts a pipeline child workflow, the newsletter row is annotated as skipped, and the batch result reports `skippedCount: 1`

#### Scenario: Empty watchlist processes nothing
- **Given** a tenant with no watchlist entries
- **When** a batch of 5 emails is processed
- **Then** all 5 are skipped, `skippedCount` is 5, and no AI call is made

#### Scenario: Gate applies to both trigger modes
- **Given** the same tenant and watchlist
- **When** the workflow runs via the sync path (`emailIds`) or the search path (`searchQuery`)
- **Then** the sender gate is applied identically in both modes

## MODIFIED Requirements

### Requirement: Per-batch result envelope
The workflow MUST return `{ totalEmails, processedCount, skippedCount, failedCount, transactions: [...], errors: [{ emailId, error }] }` so callers can inspect a batch outcome via `GET /api/workflows/:id`. `skippedCount` counts emails gated by the sender watchlist; they appear in neither `errors` nor `failedCount`.

#### Scenario: Mixed batch outcome
- **Given** a batch of 4 emails: 2 from watched senders (1 stores a transaction, 1 is classified non-transactional), 2 from unwatched senders
- **When** the workflow finishes
- **Then** the result reports `totalEmails: 4, processedCount: 1, skippedCount: 2, failedCount: 1`
