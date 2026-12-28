# Budgets — Delta

## ADDED Requirements

### Requirement: Lockable budget
A budget MUST carry a boolean `locked` flag (default `false`) that is persisted, returned on every budget read, and accepted on create/upsert and patch.
`locked` is a UI-protection flag indicating the cap and category limits should not
be edited; it MUST NOT affect how `totalBudget`, `totalSpent`, `balance`, or
carry-forward are computed. When a budget's limits are carried forward to a later
month, the carried representation MUST reflect the source row's `locked` value.

#### Scenario: Lock state round-trips
- **Given** a user has a budget for the month
- **When** they upsert it with `{ "locked": true }`
- **Then** subsequent reads of the budget return `locked: true`

#### Scenario: Defaults to unlocked
- **Given** a budget stored without a `locked` value
- **When** it is read
- **Then** `locked` is `false`

#### Scenario: Lock does not change computed totals
- **Given** a budget with a set cap and spend
- **When** `locked` is toggled
- **Then** `totalBudget`, `totalSpent`, and `balance` are unchanged
