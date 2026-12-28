# Transactions API — Delta

## ADDED Requirements

### Requirement: Spending-pace variance percentage
The spending-pace response (`GET /api/transactions/spending-pace`) MUST include
`variancePct`: the signed percentage by which the daily average exceeds (positive)
or trails (negative) the expected daily average, computed as
`round((dailyAverage − expectedDailyAverage) / expectedDailyAverage × 100)`. It
MUST be `null` when `expectedDailyAverage` is `0` (no budget, or the fixed
commitment leaves no variable budget), since there is no target to compare against.

#### Scenario: Over the budgeted pace
- **Given** a daily average of 36 and an expected daily average of 30
- **When** the user calls the endpoint
- **Then** `variancePct` is `20`

#### Scenario: Under the budgeted pace
- **Given** a daily average of 24 and an expected daily average of 30
- **When** the user calls the endpoint
- **Then** `variancePct` is `-20`

#### Scenario: No target to compare
- **Given** a user with no budget configured
- **When** they call the endpoint
- **Then** `variancePct` is `null`
