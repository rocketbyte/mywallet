# Transaction Pipeline — Delta

## ADDED Requirements

### Requirement: Fixed-expense inheritance on store
`storeTransaction` MUST flag a newly-extracted transaction (after the idempotency
and deduplication checks pass) as a fixed expense when the user's **previous
calendar month** (relative to the transaction's `transactionDate`) contains a
transaction with the same fixed-expense signature (same `category`, `amount`, and
normalised `merchant`) that is marked `isFixedExpense`. The lookup MUST be scoped
to the same tenant. This uses the same inheritance rule as manual create, so an
email-ingested recurring charge is flagged consistently with a manually-entered
one.

#### Scenario: Recurring email charge inherits the flag
- **Given** the user's May transactions include a "Netflix" 15.99 `subscriptions` transaction marked `isFixedExpense: true`
- **When** the pipeline stores a June "Netflix" 15.99 `subscriptions` transaction extracted from email
- **Then** the stored transaction has `isFixedExpense: true`

#### Scenario: Non-recurring charge is not flagged
- **Given** the user has no fixed transaction matching the new one's signature in the previous month
- **When** the pipeline stores the new transaction
- **Then** it is stored with `isFixedExpense: false`

#### Scenario: Inheritance does not change dedup/idempotency
- **Given** a store call that is a duplicate by `(userId, emailId)` or recent-amount rules
- **When** `storeTransaction` runs
- **Then** it still returns the duplicate result and does NOT create a row (the inheritance check only applies to genuinely new inserts)
