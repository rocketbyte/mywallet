# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Fixed-expense group propagation
When `PATCH /api/transactions/:id` sets `isFixedExpense`, the system MUST apply
the same value to transactions owned by the caller that share the target's
**fixed-expense signature** — the tuple (`category`, `amount`, `merchant`) within
the caller's tenant — **and fall within a 3-month trailing window** anchored on
the target's `transactionDate`. The window starts on the first day of the month
two calendar months before the target's month and ends on the target's
`transactionDate` inclusive (e.g. a target dated 2026-06-06 ⇒ window
`2026-04-01 … 2026-06-06`).

The marked (target) transaction MUST always be updated, even when it falls
outside the window. Propagation MUST NOT cross tenant boundaries, MUST be
idempotent, and MUST be symmetric (setting `false` clears the matching in-window
group). The PATCH response MUST return the targeted transaction reflecting the
new value.

#### Scenario: Marking propagates only within the 3-month window
- **Given** a user has matching "Netflix" transactions dated 2026-06-06, 2026-05-06, 2026-04-06, and 2026-01-06 (all category `subscriptions`, amount 15.99)
- **When** they `PATCH` the 2026-06-06 transaction with `{ "isFixedExpense": true }`
- **Then** the 2026-06-06, 2026-05-06, and 2026-04-06 transactions are marked `isFixedExpense: true`, and the 2026-01-06 transaction (before 2026-04-01) is left `isFixedExpense: false`

#### Scenario: Marked transaction outside any prior data is still flagged
- **Given** a user has a single "Gym" transaction dated 2026-06-06 with no matching siblings
- **When** they `PATCH` it with `{ "isFixedExpense": true }`
- **Then** that transaction is stored with `isFixedExpense: true`

#### Scenario: Unmarking clears the in-window group
- **Given** the three in-window "Netflix" transactions are all `isFixedExpense: true`
- **When** the user `PATCH`es the 2026-06-06 one with `{ "isFixedExpense": false }`
- **Then** all three in-window transactions are set back to `isFixedExpense: false`

#### Scenario: Propagation is tenant-scoped
- **Given** two different users each have an in-window "Netflix" transaction in `subscriptions` for 15.99
- **When** user A marks theirs as a fixed expense
- **Then** only user A's transaction is updated and user B's is unchanged

## ADDED Requirements

### Requirement: Period fixed-expense total
`GET /api/transactions/balance` MUST include a `fixedExpenses` number: the sum of
the caller's debit (expense) transactions in the requested date range whose
`isFixedExpense` is `true`. It MUST be computed in the same aggregation pass as
the other period totals, scoped to the caller's tenant, and MUST be `0` when no
fixed expenses fall in the range. The value MUST be non-negative (a magnitude,
consistent with how `debits` is reported).

#### Scenario: Balance reports the fixed-expense subtotal
- **Given** a period containing $1,800 of expenses, of which $1,200 is on transactions flagged `isFixedExpense: true`
- **When** the user calls `GET /api/transactions/balance` for that period
- **Then** the response includes `fixedExpenses: 1200` alongside the existing totals

#### Scenario: No fixed expenses in range
- **Given** a period whose expenses are all one-off (none flagged fixed)
- **When** the user calls `GET /api/transactions/balance`
- **Then** the response includes `fixedExpenses: 0`
