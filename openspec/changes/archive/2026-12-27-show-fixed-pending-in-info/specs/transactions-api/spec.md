# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Safe-to-spend figures
The spending-pace response (`GET /api/transactions/spending-pace`) MUST include
the user's remaining discretionary money and the fixed reserve behind it:

- `safeToSpendRemaining` = `max(0, variableBudget − variableExpenses)` — the
  discretionary money still available this month. `null` when no budget.
- `safeToSpendPerDay` = `safeToSpendRemaining ÷ max(1, daysInMonth − daysElapsed +
  1)` (remaining days **include today**, so on the first day with nothing spent it
  equals the flat target `variableBudget ÷ daysInMonth`). `null` when no budget.
- `reservedForFixed` = `max(0, fixedExpenses − (debits − variableExpenses))` — the
  recurring fixed commitment **not yet posted** this month (the fixed amount still
  pending to pay). It MUST be computed regardless of whether a budget is set, and
  be `0` when nothing is pending (never `null`).

The two safe-to-spend values MUST be `0` when the variable budget is exhausted and
`null` when no budget is configured. All MUST honour the period's expense filter
and be anchored on the server's current date.

#### Scenario: Reserve is the fixed not yet posted
- **Given** a recurring fixed commitment of 600, of which 500 has posted in range
- **When** the user calls the endpoint
- **Then** `reservedForFixed` is `100`

#### Scenario: Pending fixed is reported without a budget
- **Given** a user with no budget but a fixed commitment of 600, of which 500 has posted
- **When** the user calls the endpoint
- **Then** `reservedForFixed` is `100` (even though `safeToSpendRemaining` is null)

#### Scenario: Nothing pending
- **Given** all of the fixed commitment has posted this month
- **When** the user calls the endpoint
- **Then** `reservedForFixed` is `0`
