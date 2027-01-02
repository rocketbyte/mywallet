# Tasks — adopt-canonical-category-taxonomy

## Implementation
- [x] Update the `extract_transaction` prompt (`scripts/seed-pipeline-steps.ts`): category instruction + schema enum now use the canonical lowercase keys, default `other`.
- [x] Apply the updated `extract_transaction` prompt to the live DB (`--force --only extract_transaction` → version 6).
- [x] Add a one-time migration script (`scripts/migrate-category-taxonomy.ts`): maps `Transaction.category` (case-insensitive old→canonical, unknown→`other`) and `Budget.categories[].category` (`services`→`bills`, `home`→`housing`). Idempotent; `--dry` preview supported.
- [x] Run the migration against the live DB. Result: 11 transaction categories lowercased/mapped (Bills→bills, Healthcare→health, Subscription→subscriptions, … ~327 docs), 3 legacy junk budgets normalized; re-run is a no-op.

## Tests
- [x] Mapping logic verified via the client resolver unit tests (`mintly-app/services/__tests__/categories.test.ts`); the migration's `canonicalCategory` mirrors it (`Food`→`food`, `Healthcare`→`health`, `Subscription`→`subscriptions`, `services`→`bills`, `home`→`housing`, unknown→`other`, canonical→unchanged).

## Cross-repo handoff
- [ ] Deploy backend (new prompt + migration) before/with the mintly-app consumer change.
- [ ] Archive both change folders the same day.
