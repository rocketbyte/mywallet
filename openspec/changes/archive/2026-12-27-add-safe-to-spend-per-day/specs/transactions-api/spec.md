# Transactions API — Delta

## ADDED Requirements

### Requirement: Safe-to-spend figures
The spending-pace response (`GET /api/transactions/spending-pace`) MUST include
the user's remaining discretionary money and the fixed reserve behind it:

- `safeToSpendRemaining` = `max(0, variableBudget − variableExpenses)` — the
  discretionary money still available this month.
- `safeToSpendPerDay` = `safeToSpendRemaining ÷ max(1, daysInMonth − daysElapsed +
  1)` (remaining days **include today**, so on the first day with nothing spent it
  equals the flat target `variableBudget ÷ daysInMonth`).
- `reservedForFixed` = `max(0, fixedExpenses − (debits − variableExpenses))` — the
  recurring fixed commitment **not yet posted** this month, i.e. the part of the
  raw budget balance reserved before discretionary spend.

All three MUST be `0` when the variable budget is exhausted (or no fixed remains),
and `null` when no budget is configured. They MUST honour the period's expense
filter and be anchored on the server's current date.

#### Scenario: Remaining and per-day, today included
- **Given** a variable budget of 900, variable spend so far of 270, on day 10 of a 30-day month (21 days remain including today)
- **When** the user calls the endpoint
- **Then** `safeToSpendRemaining` is `630` and `safeToSpendPerDay` is `30` (630 ÷ 21)

#### Scenario: Reserve is the fixed not yet posted
- **Given** a recurring fixed commitment of 600, of which 500 has posted in range
- **When** the user calls the endpoint
- **Then** `reservedForFixed` is `100`

#### Scenario: Variable budget exhausted
- **Given** variable spend meeting or exceeding the variable budget
- **When** the user calls the endpoint
- **Then** `safeToSpendRemaining` and `safeToSpendPerDay` are `0`

#### Scenario: No budget
- **Given** a user with no budget configured
- **When** they call the endpoint
- **Then** `safeToSpendRemaining`, `safeToSpendPerDay`, and `reservedForFixed` are `null`
