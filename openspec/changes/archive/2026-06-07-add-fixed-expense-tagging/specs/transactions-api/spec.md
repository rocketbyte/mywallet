# Transactions API — Delta

## ADDED Requirements

### Requirement: Fixed-expense flag
Every transaction MUST carry a boolean `isFixedExpense` indicating whether the
user has marked it as a recurring fixed expense. New transactions (manual or
pipeline-ingested) MUST default `isFixedExpense` to `false`. The flag MUST be
included in every transaction returned by the read and write endpoints
(`GET /api/transactions`, `GET /api/transactions/:id`, `POST /api/transactions`,
`PATCH /api/transactions/:id`).

#### Scenario: Flag is present and defaults to false
- **Given** a transaction the user has never marked
- **When** the client reads it via `GET /api/transactions/:id`
- **Then** the response transaction includes `isFixedExpense: false`

### Requirement: Fixed-expense group propagation
When `PATCH /api/transactions/:id` sets `isFixedExpense`, the system MUST apply
the same value to every transaction owned by the caller that shares the target's
**fixed-expense signature** — the tuple (`category`, `amount`, `merchant`) within
the caller's tenant — including the target itself. Propagation MUST NOT cross
tenant boundaries, MUST be idempotent (re-marking an already-marked group changes
nothing), and MUST be symmetric (setting `false` clears the whole group). The
PATCH response MUST return the targeted transaction reflecting the new value.

#### Scenario: Marking one recurring charge marks the whole group
- **Given** a user has three "Netflix" transactions in category `subscriptions`, each for amount 15.99
- **When** they `PATCH` one of them with `{ "isFixedExpense": true }`
- **Then** all three transactions are stored with `isFixedExpense: true`, and the targeted transaction is returned with `isFixedExpense: true`

#### Scenario: Unmarking clears the group
- **Given** the three "Netflix" transactions are all marked `isFixedExpense: true`
- **When** the user `PATCH`es one of them with `{ "isFixedExpense": false }`
- **Then** all three transactions are stored with `isFixedExpense: false`

#### Scenario: Propagation is tenant-scoped
- **Given** two different users each have a "Netflix" transaction in `subscriptions` for 15.99
- **When** user A marks theirs as a fixed expense
- **Then** only user A's transaction is updated and user B's transaction is unchanged

#### Scenario: Non-matching transactions are untouched
- **Given** a user has a "Netflix" charge for 15.99 and a separate "Spotify" charge for 9.99
- **When** the user marks the "Netflix" charge as a fixed expense
- **Then** the "Spotify" charge keeps `isFixedExpense: false`

## MODIFIED Requirements

### Requirement: Edit selected fields
`PATCH /api/transactions/:id` MUST accept partial updates to `merchant`,
`amount`, `currency`, `category`, `subcategory`, `transactionType`, `note`,
`transactionDate`, and `isFixedExpense`. AI-only fields (`confidence`,
`extractedData`, `workflowId`) MUST be read-only via this API.

When the patch payload includes `isFixedExpense`, the value MUST be a boolean and
MUST be propagated to the target's fixed-expense signature group as described in
the "Fixed-expense group propagation" requirement (not written to the target row
alone).

#### Scenario: User corrects a miscategorized transaction
- **Given** a transaction auto-categorized as `Other`
- **When** the user patches it with `{ "category": "Subscriptions" }`
- **Then** the row is updated and budget aggregations reflect the new category

#### Scenario: User marks a transaction as a fixed expense
- **Given** a transaction the user recognizes as a recurring fixed cost
- **When** the user patches it with `{ "isFixedExpense": true }`
- **Then** the row (and every other transaction sharing its category, amount, and merchant) is stored with `isFixedExpense: true`
