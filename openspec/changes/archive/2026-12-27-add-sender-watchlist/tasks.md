# Tasks — add-sender-watchlist

## Implementation
- [x] Model: `watched-sender.model.ts` in `packages/temporal-workflows/src/models` — `{ userId, value, kind, source, timestamps }`, unique `{ userId, value }` index; export from models index.
- [x] Shared matcher: `packages/temporal-workflows/src/shared/sender-match.ts` — pure `extractSenderAddress(fromHeader)`, `normalizeSenderEntry(input)`, `senderMatchesWatchlist(from, entries)` (address exact, domain + subdomain suffix).
- [x] Activity: `getWatchedSenders(userId)` on the email activities (returns normalized entries).
- [x] Workflow: sender gate in `email-processing.workflow.ts` — load list once, skip non-matching emails (annotate row via `updateEmailProcessing`, `skippedCount++`), never start the pipeline child for them; empty list skips everything.
- [x] Types: add `skippedCount` to `EmailProcessingResult`.
- [x] API: `sender.service.ts`, `sender.controller.ts`, `sender.routes.ts` (GET `/senders`, POST `/senders`, DELETE `/senders/:id`) with OpenAPI annotations; register under `/senders` in `routes/index.ts`.
- [x] Backfill script: `scripts/backfill-watched-senders.ts` — distinct senders of emails with a linked `transactionId`, upsert as `address`/`backfill` entries; `--dry-run` support; idempotent.
- [x] Update the capability catalog in `openspec/AGENTS.md` with `sender-watchlist`.
- [x] Enforce the watchlist on the manual trigger too: `POST /api/pipeline/run/:emailId` rejects unwatched senders with 403 `SENDER_NOT_WATCHED` (add sender → reprocess).

## Tests
- [x] Unit: `sender-match` pure functions (header parsing, address vs domain vs subdomain, case-insensitivity, garbage input).
- [x] Integration (mongodb-memory-server): senders service CRUD — normalization, idempotent add, cross-tenant 404, tenant-scoped list.
- [x] Backfill verified live against the dev database: dry-run reviewed, real run inserted 55 entries across 9 users, re-run inserted 0 (idempotent).

## Rollout
- [x] Run `npx tsx scripts/backfill-watched-senders.ts --dry-run` against production data and review per-user counts (2026-07-16, via kubectl port-forward: 9 users / 55 senders).
- [x] Run the backfill for real on production (55 entries confirmed in `watched_senders`; re-run inserted 0 — idempotent).
- [ ] Deploy the new backend/worker images (helm release) so the gate + `/api/senders` go live, then ship the app build.

## Cross-repo handoff
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
