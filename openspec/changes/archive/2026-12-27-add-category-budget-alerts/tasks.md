# Tasks — add-category-budget-alerts

## Data model
- [x] Add `readAt?: Date` and `dedupeKey?: string` to the `Alert` model.
- [x] Add a partial unique index `{ userId: 1, dedupeKey: 1 }` (unique where `dedupeKey` exists).

## Shared budget-limit resolver
- [x] Extract the effective (carry-forward-aware) budget resolution + per-category limit
      lookup into `temporal-workflows/src/shared/budget-limit.ts` so both `budget.service.ts`
      and the store activity use one implementation.
- [x] Refactor `budget.service.ts` (`resolveEffective`) to consume the shared resolver
      (no behavior change).

## Generation (backend)
- [x] In the `storeTransaction` activity, after the transaction for the email is resolved,
      for `debit` transactions: aggregate the category's month-to-date debit total for the
      transaction's month, resolve the effective category limit, and when `mtd >= limit`
      create an `over` alert with `dedupeKey = over:budget:<category>:<year>-<month>`.
      (Implemented in `shared/budget-alert.ts`, called from the store activity.)
- [x] Run the evaluation on both the genuine-insert return and the same-email idempotent
      return so a retry after a partial failure still creates the alert.
- [x] Create the alert via an upsert-if-absent on `(userId, dedupeKey)`; swallow the
      duplicate-key error from a concurrent race.
- [x] Compose `title`/`body` server-side (category, spent, limit, percentage, tenant currency).
- [x] Also evaluate on the **manual** create path (`POST /api/transactions` →
      `transaction.service.create`), so a manually-entered debit that crosses the limit
      raises the alert too — "when a debit is stored" covers both ingestion paths.

## Read state (backend)
- [x] `markRead` sets `read: true` + `readAt: now` only on the first transition
      (filter on `read: false`) so re-marking does not advance `readAt`.
- [x] Add `readAt` to `AlertDTO` and the alert service mapping.

## Tests
- [x] Store activity / helper: debit crossing the limit creates exactly one `over` alert
      with the expected `dedupeKey` and body.
- [x] Idempotency: a second same-category debit in the same month, a retry, and a replay
      each create no additional alert.
- [x] Carry-forward: a category with only a prior-month limit still triggers.
- [x] Negatives: credit transaction, unbudgeted category, and `$0` limit trigger nothing.
- [x] `markRead` sets `readAt` once and is idempotent on re-mark (+ tenant scoping).
- [x] Regression: existing `pipeline.store-dedup` and `budget.service` suites still pass.

## Verify
- [ ] End-to-end in a live environment: ingest an email that pushes a budgeted category over
      its limit, confirm the `over` alert appears in `GET /api/alerts`, the frontend bell
      badge increments, the item renders highlighted, and tapping it clears the badge and
      highlight. (Core logic verified via mongodb-memory-server tests exercising the real
      models; the full Gmail→Temporal→LLM path was not run in the dev sandbox.)
