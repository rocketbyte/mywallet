# Transactions API — Delta

## ADDED Requirements

### Requirement: Variable (non-fixed) expense total
`GET /api/transactions/balance` MUST include a `variableExpenses` number: the sum
of the caller's debit (expense) transactions in the requested date range whose
`isFixedExpense` is not `true`. It MUST be computed in the same aggregation pass
as the other period totals, honor the same `startDate`/`endDate` filters, be
tenant-scoped, and be a non-negative magnitude (consistent with `debits`). It
MUST be `0` when the range has no non-fixed expenses.

#### Scenario: Balance reports the variable-expense subtotal
- **Given** a period with $1,800 of expenses, of which $1,200 is on transactions flagged `isFixedExpense`
- **When** the user calls `GET /api/transactions/balance` for that period
- **Then** the response includes `variableExpenses: 600` alongside `debits: 1800`

#### Scenario: Honors the date filter
- **Given** expenses spread across several months, some fixed and some not
- **When** the user calls `GET /api/transactions/balance?startDate=…&endDate=…`
- **Then** `variableExpenses` reflects only the non-fixed expenses inside that range

#### Scenario: No variable expenses
- **Given** a period whose every expense is flagged `isFixedExpense`
- **When** the user calls `GET /api/transactions/balance`
- **Then** `variableExpenses` is `0`
