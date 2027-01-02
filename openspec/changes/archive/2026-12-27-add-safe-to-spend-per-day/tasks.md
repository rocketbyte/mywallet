# Tasks — add-safe-to-spend-per-day

## Backend (transactions-api)
- [x] `SpendingPaceDTO`: add `safeToSpendPerDay: number | null`.
- [x] `computeSpendingPace`: compute `max(0, variableBudget − variableExpenses) ÷ max(1, daysInMonth − daysElapsed)`; null when no budget.
- [x] Pace OpenAPI JSDoc: document `safeToSpendPerDay`.

## Frontend (dashboard)
- [x] `SpendingPace` type + `use-dashboard-data`: expose `safeToSpendPerDay`.
- [x] Daily-avg info-sheet footer: go-forward guidance ("spend up to $X/day for the rest of the month"); "budget used up" when 0; omitted when null.

## Tests
- [x] `computeSpendingPace`: safe-to-spend = remaining ÷ days-left; 0 when overspent; null when no budget.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
