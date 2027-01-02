# Tasks — inherit-fixed-expense-on-ingestion

## Implementation
- [x] Add a shared `fixed-expense.ts` (in `temporal-workflows/src/shared`): `previousMonthRange(date)` and `findInheritedFixedExpense({ userId, category, amount, merchant, transactionDate })` querying the Transaction model for a previous-month signature match flagged `isFixedExpense`. Export from `shared/index.ts`.
- [x] `TransactionService.create` (backend-apis): compute `isFixedExpense = (input.isFixedExpense === true) || findInheritedFixedExpense(...)` using the normalised merchant / abs amount / category / date about to be persisted.
- [x] `pipeline.activities.storeTransaction`: after the dedup/idempotency checks, compute the inherited flag and pass `isFixedExpense` into the save input.
- [x] `MongoDBTransactionRepository.save`: persist `isFixedExpense` from the save input (default `false`).

## Tests
- [ ] Unit: `findInheritedFixedExpense` returns true only for a previous-month, same-signature, flagged, same-tenant match.
- [ ] API test: manual create inherits the flag from a previous-month fixed expense; not when absent; explicit `true` always wins.
- [ ] Pipeline test: a stored recurring transaction inherits the flag; dedup/idempotency paths are unaffected.
