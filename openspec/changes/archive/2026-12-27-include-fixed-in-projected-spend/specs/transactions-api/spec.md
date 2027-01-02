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
the same recurring fixed-expense total returned by
`GET /api/transactions/fixed-expenses` (reused, not re-queried separately).
`variableBudget` MUST be the current budget minus the period's fixed expenses
(floored at 0). `status` MUST be one of `under | near | over | none`, derived
from the **variable** projection (`dailyAverage × daysInMonth`) vs
`variableBudget` — reflecting whether the variable pace lands under, slightly
over (≤15%), or well over the variable budget, or `none` when no budget is set.

#### Scenario: Projection includes fixed costs
- **Given** projected variable spend of $900 and a fixed-expense total of $300
- **When** the user calls `GET /api/transactions/spending-pace`
- **Then** `projectedExpenses` is 1200

#### Scenario: Status reflects only the variable pace
- **Given** a projected variable spend within the variable budget but a large fixed total
- **When** the user calls the endpoint
- **Then** `status` is `under` (the fixed total inflates `projectedExpenses` but not the colour)

#### Scenario: No budget set
- **Given** a user with no budget configured
- **When** they call the endpoint
- **Then** `status` is `none` and `projectedExpenses` still includes the fixed total
