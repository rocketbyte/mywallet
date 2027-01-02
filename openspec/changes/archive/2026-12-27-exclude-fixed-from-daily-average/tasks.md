# Tasks — exclude-fixed-from-daily-average

## Backend (transactions-api)
- [x] `getBalance`: add a `variable` facet — sum of `amount` where `transactionType: 'debit'` and `isFixedExpense != true`; include `variableExpenses` in `BalanceDTO`.
- [x] Document `variableExpenses` in the balance OpenAPI JSDoc.

## Frontend (dashboard)
- [x] `Balance` type: add `variableExpenses: number`.
- [x] `use-dashboard-data`: compute `dailyAvg` from `balance.variableExpenses / daysElapsed` (was `totalSpent / daysElapsed`); 0 while loading.

## Tests
- [x] API: `variableExpenses` = in-range non-fixed debit sum; honors date filter; 0 when all fixed.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
