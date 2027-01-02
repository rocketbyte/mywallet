# Transactions API — Delta

## ADDED Requirements

### Requirement: Category values are canonical keys
`Transaction.category` MUST be one of the canonical category keys defined by the transaction-pipeline capability (`food`, `groceries`, `transport`, `travel`, `shopping`, `bills`, `housing`, `health`, `entertainment`, `subscriptions`, `education`, `personal`, `income`, `transfer`, `other`). The API MUST surface the stored key verbatim (no relabeling at the API layer). Budget category keys MUST draw from the same canonical set.

#### Scenario: API returns the canonical key
- **Given** a stored transaction categorized `food`
- **When** it is returned by the transactions API
- **Then** the `category` field is the string `food`

### Requirement: One-time migration of existing categories
A one-time, idempotent migration MUST relabel existing stored category strings to the canonical keys: case-insensitively for transactions (`Food`→`food`, `Transport`→`transport`, `Bills`→`bills`, `Healthcare`→`health`, `Travel`→`travel`, `Shopping`→`shopping`, `Entertainment`→`entertainment`, `Education`→`education`, `Personal`→`personal`, `Subscription`→`subscriptions`, `Transfer`→`transfer`, `Other`→`other`), and for budget category keys (`services`→`bills`, `home`→`housing`; others already canonical). Any value with no mapping MUST become `other`. Re-running the migration MUST be safe (already-canonical values are left unchanged).

#### Scenario: Legacy values are migrated
- **Given** transactions stored with `Food`, `Healthcare`, and `Subscription`
- **When** the migration runs
- **Then** they become `food`, `health`, and `subscriptions`

#### Scenario: Budget keys are migrated
- **Given** a budget with category keys `services` and `home`
- **When** the migration runs
- **Then** they become `bills` and `housing`

#### Scenario: Migration is idempotent
- **Given** the migration has already run
- **When** it runs again
- **Then** no canonical value is changed
