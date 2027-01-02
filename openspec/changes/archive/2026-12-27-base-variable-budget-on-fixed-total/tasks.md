# Tasks — base-variable-budget-on-fixed-total

## Backend (transactions-api)
- [x] `computeSpendingPace`: compute `variableBudget = max(0, budgetLimit − fixedExpenses)` (drop the in-range `debits − variableExpenses`); remove the now-unused `debits` input.
- [x] `getSpendingPace`: stop passing `debits`.
- [x] Update the `variableBudget` DTO doc.

## Tests
- [x] `computeSpendingPace`: variableBudget uses the fixed-expenses total; status/expected follow.

## Cross-repo handoff
- [ ] Backend-only; no sibling change.
