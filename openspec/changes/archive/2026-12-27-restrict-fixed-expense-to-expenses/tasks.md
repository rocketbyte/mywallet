# Tasks — restrict-fixed-expense-to-expenses

## Backend (transactions-api)
- [x] Add a `FixedExpenseOnIncomeError` (typed) the controller maps to HTTP 400.
- [x] `TransactionService.update`: when setting `isFixedExpense: true`, resolve the row's resulting `transactionType` and throw if it is `credit`.
- [x] `TransactionService.create`: reject explicit `isFixedExpense: true` on a credit; only run inheritance / set the flag for debit rows.
- [x] `propagateFixedExpense`: scope the `updateMany` to `transactionType: 'debit'`.
- [x] `pipeline.activities.storeTransaction`: only inherit the flag when `transactionType === 'debit'`.
- [x] Controller create + update: catch `FixedExpenseOnIncomeError` → 400.

## Frontend (transactions-list)
- [x] `TransactionActionsMenu`: render the "Mark as fixed expense" toggle only when the row is an expense (not income).

## Tests
- [x] API: PATCH `{ isFixedExpense: true }` on a credit → 400, row unchanged; `{ transactionType: 'debit', isFixedExpense: true }` → allowed.
- [x] Activity/service: propagation skips credits; a credit never inherits the flag.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
