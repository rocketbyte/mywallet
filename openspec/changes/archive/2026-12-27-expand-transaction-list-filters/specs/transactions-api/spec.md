# Transactions API — Delta

## MODIFIED Requirements

### Requirement: List with filters
`GET /api/transactions` MUST return the caller's transactions, sorted by `transactionDate` descending, and MUST be the authoritative server-side filter surface for the list. Supported filters: `category` (exact match on the stored category key), `search` (case-insensitive substring match against `merchant` AND `note`), `startDate` and `endDate` (inclusive bounds on `transactionDate`), `isFixedExpense`, and `isRecurrent`.

`isFixedExpense` and `isRecurrent` are optional boolean filters accepting exactly
`true` or `false`. When present, each restricts the result to rows whose stored
flag equals the requested value; when absent, the flag does not constrain the
result. The two flag filters MAY be combined with each other and with every other
filter. Any value other than `true` or `false` MUST be rejected with HTTP 400 and
no rows.

Filters MUST be applied in the database query so that only matching rows are returned. Pagination via `limit` (default 50, max 200) and `offset`. The response includes `{ transactions: [...], pagination: { total, limit, offset } }`, where `total` MUST reflect the count of rows matching the active filters (not the unfiltered collection), so a client can page through the filtered result without fetching non-matching rows.

#### Scenario: Filter by category and date range
- **Given** the user has 100 transactions across many categories
- **When** they call `GET /api/transactions?category=food&startDate=2026-05-01&endDate=2026-05-31&limit=20`
- **Then** the response contains only Food transactions in May 2026, capped at 20, with a `pagination.total` count of all matching rows

#### Scenario: Search matches merchant or note
- **Given** a transaction with merchant "Shell" and another whose `note` contains "shell collection"
- **When** the user calls `GET /api/transactions?search=shell`
- **Then** both rows are returned, because `search` matches `merchant` and `note` case-insensitively

#### Scenario: Filtered total drives pagination
- **Given** the user has 500 transactions but only 12 in category `groceries`
- **When** they call `GET /api/transactions?category=groceries&limit=50`
- **Then** `pagination.total` is 12 and `hasMore` is false, regardless of the unfiltered collection size

#### Scenario: Filter to fixed expenses only
- **Given** the user has 40 transactions, 6 of which are marked `isFixedExpense: true`
- **When** they call `GET /api/transactions?isFixedExpense=true`
- **Then** only the 6 fixed-expense rows are returned and `pagination.total` is 6

#### Scenario: Filter to recurrent transactions only
- **Given** the user has 3 transactions marked `isRecurrent: true`
- **When** they call `GET /api/transactions?isRecurrent=true`
- **Then** only those 3 rows are returned and `pagination.total` is 3

#### Scenario: Flag filter combines with the existing filters
- **Given** the user has fixed expenses in several categories and months
- **When** they call `GET /api/transactions?isFixedExpense=true&category=subscriptions&startDate=2026-06-01&endDate=2026-06-30`
- **Then** only June 2026 `subscriptions` rows with `isFixedExpense: true` are returned

#### Scenario: Invalid flag value is rejected
- **Given** any authenticated caller
- **When** they call `GET /api/transactions?isFixedExpense=yes`
- **Then** the response is HTTP 400 with a structured error and no transactions

#### Scenario: Flag filters are tenant-scoped
- **Given** user B has recurrent transactions
- **When** user A calls `GET /api/transactions?isRecurrent=true`
- **Then** only user A's recurrent transactions are returned
