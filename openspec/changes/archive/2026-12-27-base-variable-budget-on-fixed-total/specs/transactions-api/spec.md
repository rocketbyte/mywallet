# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Spending-pace endpoint
`GET /api/transactions/spending-pace` MUST return the caller's backend-computed
spending pace for a date range as `{ dailyAverage, expectedDailyAverage,
projectedExpenses, variableBudget, status, daysElapsed, daysInMonth }`. The
computation MUST honour the `startDate`/`endDate` filters (for the expense data),
be tenant-scoped, and be anchored on the server's current date for the day
counts. `dailyAverage` MUST be the period's variable (non-fixed) expenses divided
by days elapsed. `projectedExpenses` MUST be the projected month-end **total**
spend = `(dailyAverage × daysInMonth) + fixedExpenses`, where `fixedExpenses` is
the recurring fixed-expense total returned by `GET /api/transactions/fixed-expenses`
(deduped previous+current month). `variableBudget` MUST be `max(0, budget −
fixedExpenses)` using **that same** recurring fixed-expense total (which reflects
fixed commitments known from the previous month, not only those posted in range).
`expectedDailyAverage` MUST be `variableBudget ÷ daysInMonth`. `status` MUST be
one of `under | near | over | none`, derived from the variable projection
(`dailyAverage × daysInMonth`) vs `variableBudget`, or `none` when no budget is
set.

#### Scenario: Variable budget subtracts the full fixed commitment
- **Given** a monthly budget of 1500 and a recurring fixed-expense total of 600 (even if only part has posted this month)
- **When** the user calls `GET /api/transactions/spending-pace`
- **Then** `variableBudget` is 900 and `expectedDailyAverage` is `900 ÷ daysInMonth`

#### Scenario: Status reflects the corrected variable budget
- **Given** the recurring fixed total leaves a variable budget the variable projection stays within
- **When** the user calls the endpoint
- **Then** `status` is `under`

#### Scenario: No budget set
- **Given** a user with no budget configured
- **When** they call the endpoint
- **Then** `status` is `none`
