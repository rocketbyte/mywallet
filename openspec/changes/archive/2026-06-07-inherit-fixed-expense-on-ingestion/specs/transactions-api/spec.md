# Transactions API — Delta

## ADDED Requirements

### Requirement: Fixed-expense inheritance on manual create
On `POST /api/transactions`, the system MUST flag the new transaction as a fixed
expense — unless the request explicitly sets `isFixedExpense` to `true` (which is
always honoured) — when the caller's **previous calendar month** (relative to the
new transaction's `transactionDate`) contains a transaction with the same
fixed-expense signature (same `category`, `amount`, and normalised `merchant`)
that is marked `isFixedExpense`. The lookup MUST be scoped to the caller's tenant.

#### Scenario: New manual transaction inherits the flag from last month
- **Given** the user has a "Gym" transaction for 40 in category `health` dated in May, marked `isFixedExpense: true`
- **When** in June the user creates `{ merchant: "Gym", amount: 40, category: "health", transactionType: "debit", transactionDate: "2026-06-03" }` without setting `isFixedExpense`
- **Then** the created transaction is stored with `isFixedExpense: true`

#### Scenario: No previous-month match leaves it unflagged
- **Given** the user has no fixed "Gym" transaction in May
- **When** they create a June "Gym" transaction without setting `isFixedExpense`
- **Then** the created transaction is stored with `isFixedExpense: false`

#### Scenario: Inheritance is tenant-scoped
- **Given** user B has a fixed "Gym" 40 `health` transaction in May
- **When** user A creates a June "Gym" 40 `health` transaction
- **Then** user A's transaction is NOT auto-flagged from user B's data
