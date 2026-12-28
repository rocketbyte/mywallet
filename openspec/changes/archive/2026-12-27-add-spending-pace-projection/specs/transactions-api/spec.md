# Transactions API — Delta

## ADDED Requirements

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

#### Scenario: On-track pace
- **Given** a user whose projected variable spend is below their variable budget
- **When** they call `GET /api/transactions/spending-pace`
- **Then** `status` is `under`

#### Scenario: Slightly over
- **Given** a projected variable spend between 100% and 115% of the variable budget
- **When** they call the endpoint
- **Then** `status` is `near`

#### Scenario: Well over
- **Given** a projected variable spend above 115% of the variable budget
- **When** they call the endpoint
- **Then** `status` is `over`

#### Scenario: No budget set
- **Given** a user with no budget configured
- **When** they call the endpoint
- **Then** `status` is `none` and `projectedExpenses` is still returned
