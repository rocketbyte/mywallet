# Design — add-sender-watchlist

## Decision 1: Gate in the workflow, not in the Gmail query

The sender gate lives in `emailProcessingWorkflow`, between loading the batch
and starting the per-email pipeline child workflow.

- It covers **both** trigger modes (webhook/sync and scheduled search) with one
  implementation.
- The Gmail `watch()` API cannot filter by sender, so webhook notifications for
  unrelated mail are unavoidable; the earliest point where every email flows
  through is the processing workflow.
- The raw email is still persisted first (existing behavior) — we keep the
  durable copy and skip only the AI work, which is where the cost is. This also
  preserves the data needed to reprocess later or to suggest senders.

Rejected alternative: filtering inside `transactionPipelineWorkflow` step 1.
That would still start a child workflow per unrelated email (history noise,
task-queue load) and buries a tenant-config concern inside the AI pipeline.

## Decision 2: Empty watchlist = nothing goes to the AI (strict)

This is the requested behavior ("the AI will only receive the emails from the
bank"). The failure mode — a user with an empty list gets no transactions — is
mitigated on three fronts:

1. **Backfill** populates the list for every existing tenant with extraction
   history before the gate deploys.
2. **Onboarding** (frontend side of this change) walks new users through adding
   their bank senders.
3. The settings screen shows an explicit warning state when the list is empty.

Rejected alternative: "empty list = process everything" (permissive). It
silently defeats the point for any user who skips onboarding, and creates a
confusing hybrid ("adding your first sender suddenly *reduces* coverage").
Strict is predictable: what is on the list is what gets analyzed.

## Decision 3: Entry model — exact address or whole domain

An entry is a single normalized string plus a kind:

- `address` — `alertas@bancopopular.com.do` (exact, case-insensitive match on
  the address extracted from the `From:` header).
- `domain` — `bancopopular.com.do` (matches any address at the domain or any
  of its subdomains, e.g. `no-reply@notificaciones.bancopopular.com.do`).

Users enter either a full address or a domain (a leading `@` is accepted and
stripped). Normalization: trim, lowercase, strip display name / angle brackets.
Banks rotate local parts (`alerts@`, `no-reply@`, `notificaciones@`) far more
often than domains, so domain entries are the recommended form; the backfill
stores exact addresses (what we can prove from history) and users can widen to
domains manually.

Matching is implemented as pure functions in
`packages/temporal-workflows/src/shared/sender-match.ts` so the same code is
unit-testable, usable inside deterministic workflow code, and reusable by the
backfill script and the API's validation.

## Decision 4: Storage — dedicated `watched_senders` collection

`{ userId, value, kind, source, createdAt }` with a unique
`{ userId, value }` index. A separate collection (rather than an array on
`Tenant`) keeps writes race-free (`$setOnInsert` upserts), gives each entry
provenance (`source: manual | backfill | onboarding`), and stays cheap to read
(one indexed query per workflow batch).

The workflow reads the list **once per batch** via a new `getWatchedSenders`
activity — the result is recorded in workflow history, so replays are
deterministic, and a mid-batch list edit does not split the batch's behavior.

## Decision 5: Skipped ≠ failed

A gated email is recorded via `updateEmailProcessing` with
`processingError: 'skipped: sender not in watchlist'` and `isProcessed: false`,
and counted in a new `skippedCount` field on the batch result envelope. It is
NOT pushed to `errors` (nothing failed) and the Gmail message is NOT marked as
processed. Keeping `isProcessed: false` leaves the row eligible for future
manual reprocessing.

## Rollout order (existing users must not lose ingestion)

1. Deploy the model + API + backfill script (gate not yet active) — or deploy
   everything and run the backfill immediately, since webhook traffic in the
   gap is only *skipped*, not lost (rows persist and can be reprocessed).
2. Run `npx tsx scripts/backfill-watched-senders.ts` (supports `--dry-run`).
3. Verify counts (`--dry-run` prints per-user sender counts first).
4. Ship the app update with the settings section + onboarding step.

## Workflow determinism note

Adding the `getWatchedSenders` activity changes `emailProcessingWorkflow`'s
event sequence. These workflows are short-lived (seconds per batch), so no
in-flight execution is expected to straddle a deploy; we accept the
non-determinism risk for in-flight runs instead of `patched()` gymnastics. The
long-running `gmailSubscriptionWorkflow` is untouched.
