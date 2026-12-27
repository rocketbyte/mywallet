# Transactions API

## Purpose
Read, search, and manually-curate the extracted transactions belonging to the caller's tenant. The store is append-only from the pipeline's perspective; this surface is what humans use to inspect and correct it.
## Requirements
### Requirement: List with filters
`GET /api/transactions` MUST return the caller's transactions, sorted by `transactionDate` descending. Supported filters: `category`, `search` (text match on `merchant`), `startDate`, `endDate`. Pagination via `limit` (default 50, max 200) and `offset`. Response includes `{ transactions: [...], pagination: { total, limit, offset } }`.

#### Scenario: Filter by category and date range
- **Given** the user has 100 transactions across many categories
- **When** they call `GET /api/transactions?category=Food&startDate=2026-05-01&endDate=2026-05-31&limit=20`
- **Then** the response contains only Food transactions in May 2026, capped at 20, with a `pagination.total` count of all matches

### Requirement: Single-resource read
`GET /api/transactions/:id` MUST return the transaction if it belongs to the caller's tenant, else HTTP 404.

### Requirement: Manual create
`POST /api/transactions` MUST accept a `TransactionDraft` (merchant, amount, currency, transactionDate, category, transactionType, optional subcategory, optional bankName, optional note) and MUST persist a new transaction with `userId` set from the auth context. The created transaction's `emailId` MUST be a generated synthetic id (so dedup rules still apply for future imports).

#### Scenario: User logs a cash expense manually
- **Given** a user spent $12 cash on lunch
- **When** they post `{ merchant: "Chipotle", amount: 12, currency: "USD", category: "Food", transactionType: "debit", transactionDate: "2026-05-25" }`
- **Then** a new transaction is stored against their tenant and returned in the response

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

### Requirement: Delete
`DELETE /api/transactions/:id` MUST permanently remove the row if it belongs to the caller's tenant. Budget aggregates MUST be refreshed (live or on next read) so spent totals no longer include the deleted transaction.

### Requirement: Balance endpoint
`GET /api/transactions/balance` MUST accept an optional date range (`startDate`, `endDate`) and MUST return `{ income, expenses, net, currency }` aggregated from the caller's transactions in that range. When the range is omitted, the current calendar month MUST be used.

#### Scenario: Default monthly balance
- **Given** May 2026 transactions totaling $3,000 income and $1,800 expenses
- **When** the user calls `GET /api/transactions/balance` on 2026-05-25
- **Then** the response is `{ income: 3000, expenses: 1800, net: 1200, currency: "USD" }`

### Requirement: Income vs expense classification
The balance endpoint MUST treat `transactionType: "credit"` as income and `transactionType: "debit"` as expense. The numeric `amount` is always non-negative; the sign is conveyed by `transactionType`.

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

### Requirement: Fixed-expense summary endpoint
`GET /api/transactions/fixed-expenses` MUST return the caller's recurring
fixed-expense summary as `{ total }`, where `total` is the sum over the
**distinct fixed-expense signatures** (`category` + `amount` + `merchant`) of the
caller's fixed transactions (`transactionType: "debit"` and
`isFixedExpense: true`) whose `transactionDate` falls in the **previous or current
calendar month**, anchored on the server's current date. Each distinct signature
MUST be counted exactly once (an expense recurring in both months is not
double-counted): the result is every fixed expense established in the previous
month plus any new fixed expense first appearing in the current month.

`total` MUST be tenant-scoped, `0` when there are no such transactions, and a
non-negative magnitude. The endpoint MUST be reachable by any authenticated
caller, MUST NOT require a transaction to exist, and MUST be served by its own
handler (not shadowed by `GET /api/transactions/:id`). It takes no date-range
parameters — it is a rolling two-month view of committed costs, not a per-period
figure.

#### Scenario: Recurring expense in both months is counted once
- **Given** the current date is in June and the user has a "Netflix" fixed expense of 15.99 (category `subscriptions`) dated in both May and June
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` includes 15.99 exactly once for that signature

#### Scenario: New fixed expense this month is included
- **Given** the user had a "Gym" fixed expense of 40 in May and adds a new "Insurance" fixed expense of 60 dated this month (not present in May)
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` includes both 40 (from last month) and 60 (new this month)

#### Scenario: Route is not shadowed by the id route
- **Given** the path segment `fixed-expenses`
- **When** the client calls `GET /api/transactions/fixed-expenses`
- **Then** it is served by the summary handler and NOT interpreted as `GET /api/transactions/:id` with `id = "fixed-expenses"`

#### Scenario: No fixed expenses
- **Given** the user has no transactions flagged `isFixedExpense` in the previous or current month
- **When** the user calls `GET /api/transactions/fixed-expenses`
- **Then** `total` is `0`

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

### Requirement: Recurrent flag
Every transaction MUST carry a boolean `isRecurrent` (default `false`) indicating
the user wants it re-created automatically each month. The flag MUST be included
in every transaction returned by the read and write endpoints, and
`PATCH /api/transactions/:id` MUST accept an `isRecurrent` boolean and persist it
to the target transaction only (it does NOT propagate to other rows). A non-boolean
`isRecurrent` MUST be rejected with HTTP 400.

#### Scenario: User marks a transaction recurrent
- **Given** a transaction the user wants repeated monthly
- **When** they `PATCH` it with `{ "isRecurrent": true }`
- **Then** the row is stored with `isRecurrent: true` and the response reflects it

#### Scenario: Flag defaults to false
- **Given** a newly created transaction with no recurrence specified
- **When** it is read back
- **Then** `isRecurrent` is `false`

#### Scenario: Invalid value rejected
- **Given** any transaction owned by the caller
- **When** they `PATCH` it with `{ "isRecurrent": "yes" }`
- **Then** the response is HTTP 400 and the row is unchanged

