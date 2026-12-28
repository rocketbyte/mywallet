# Tasks — add-spending-pace-projection

## Backend (transactions-api)
- [x] `SpendingPaceDTO` + `SpendingPaceStatus` types.
- [x] Pure `computeSpendingPace({ variableExpenses, debits, budgetLimit, now })` (no IO; thresholds as named constants).
- [x] `TransactionService.getSpendingPace(userId, filters, budgetLimit)` — reuses `getBalance`, runs the pure function.
- [x] Controller `getSpendingPace`: fetch current budget via `BudgetService`, call the service, return the DTO. Route `GET /transactions/spending-pace` before `/:id` + JSDoc.

## Frontend (dashboard)
- [x] `SpendingPace` type + `getSpendingPace(period)` service + `spendingPaceKeys` + `useSpendingPace(period)` hook (TanStack).
- [x] `use-dashboard-data`: source `dailyAvg`, `projectedExpenses`, `paceStatus` from the pace query.
- [x] `MobileDashboard` "Spent this period" card: replace REMAINING with PROJECTED; colour DAILY AVG by status (green/amber/red/neutral).
- [x] Add an amber colour for the "near" band; map status → colour.

## Tests
- [x] Pure `computeSpendingPace`: under/near/over/none bands; no-budget; zero days guard.
- [x] API: pace honours the date filter and the budget.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
