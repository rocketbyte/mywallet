# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Spending-pace endpoint
`GET /api/transactions/spending-pace` MUST return the caller's backend-computed
spending pace for a date range as `{ dailyAverage, expectedDailyAverage,
projectedExpenses, variableBudget, status, daysElapsed, daysInMonth }`. The
computation MUST honour the `startDate`/`endDate` filters (for the expense data),
be tenant-scoped, and be anchored on the server's current date for the day
counts. `dailyAverage` MUST be the period's variable (non-fixed) expenses divided
by days elapsed; `projectedExpenses` MUST be `dailyAverage × daysInMonth`;
`variableBudget` MUST be the current budget minus the period's fixed expenses
(floored at 0); and `status` MUST be one of `under | near | over | none`,
reflecting whether `projectedExpenses` lands under, slightly over (≤15%), or well
over `variableBudget`, or `none` when no budget is set.

When the request runs in member context and the wallet has
`showBudgetToMembers: false`, the response MUST mask every budget-derived
field — `variableBudget`, `expectedDailyAverage`, `variancePct`,
`safeToSpendRemaining`, and `safeToSpendPerDay` all `null`, plus
`budgetHidden: true` — since any one of them would let the budget value be
back-derived. `dailyAverage`, `projectedExpenses`, `reservedForFixed`,
`status`, and the day counts remain, so member clients can still colour the
pace without learning the budget value.

#### Scenario: Member with hidden budget still gets pace status
- **Given** tenant A has `showBudgetToMembers: false` and a configured budget
- **When** member B calls `GET /api/transactions/spending-pace` with `X-Wallet-Id: <tenantA>`
- **Then** `variableBudget`, `expectedDailyAverage`, `variancePct`, `safeToSpendRemaining`, and `safeToSpendPerDay` are `null` while `status` reflects the real pace band

#### Scenario: Owner unaffected by the setting
- **Given** tenant A has `showBudgetToMembers: false`
- **When** owner A calls the endpoint
- **Then** all fields contain real values
