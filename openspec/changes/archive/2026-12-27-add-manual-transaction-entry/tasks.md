# Tasks — add-manual-transaction-entry (producer / mywallet)

## Implementation
- [x] Add `TRANSACTION_SOURCES` + `isTransactionSource` to `shared/categories.ts` (exported via `shared/index.ts`).
- [x] Controller: rename `validateClassification` → `validateWritePayload` and reject an unrecognized `source` with HTTP 400 in both create and update.
- [x] Confirm create still defaults `source` to `manual` when omitted (service `create`).
- [x] Fix the `POST /transactions` OpenAPI JSDoc: `transactionDate` (not `date`/`time`), document `transactionType`, `currency`, and the `source` default.
- [x] Fix manual-create dup-key bug: `TransactionService.create` now sets a synthetic `emailId` (`manual-<uuid>`), satisfying the already-applied "Manual create" requirement. A compound *sparse* `{ userId, emailId }` index still indexes rows that have `userId`, so omitting `emailId` collided on `{ userId, null }` after the first manual row.
- [x] Migration: `scripts/drop-stale-transaction-indexes.ts` drops the leftover non-sparse unique `emailId_1` index and runs `syncIndexes()` to reconcile the collection with the model (connects with `autoIndex: false` to avoid a background-build race). Run once per environment.

## Tests
- [ ] API test: `POST /transactions` without `source` stores `source: "manual"`.
- [ ] API test: `POST /transactions` with `source: "cashh"` returns 400 and persists nothing.
- [ ] API test: `PATCH /:id` with `source: "manual"` succeeds; `source: "bogus"` returns 400 and leaves the row unchanged.

## Cross-repo handoff
- [ ] Backend deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
