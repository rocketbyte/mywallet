# Tasks — include-fixed-in-projected-spend

## Backend (transactions-api)
- [x] `computeSpendingPace`: add a `fixedExpenses` input; `projectedExpenses = projectedVariable + fixedExpenses`; keep `status` on `projectedVariable / variableBudget`.
- [x] `TransactionService.getSpendingPace`: pass `await this.computeFixedExpensesTotal(userId)` as `fixedExpenses` (reuse — no new query).
- [x] Update the `projectedExpenses` DTO doc + balance/pace OpenAPI note.

## Tests
- [x] `computeSpendingPace`: projection includes the fixed total; status unchanged (still variable-pace based); no-budget still returns projection.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
