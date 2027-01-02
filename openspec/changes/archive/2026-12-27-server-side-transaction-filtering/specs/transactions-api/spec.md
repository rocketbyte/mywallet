# Transactions API — Delta

## MODIFIED Requirements

### Requirement: List with filters
`GET /api/transactions` MUST return the caller's transactions, sorted by `transactionDate` descending, and MUST be the authoritative server-side filter surface for the list. Supported filters: `category` (exact match on the stored category key), `search` (case-insensitive substring match against `merchant` AND `note`), `startDate`, and `endDate` (inclusive bounds on `transactionDate`). Filters MUST be applied in the database query so that only matching rows are returned. Pagination via `limit` (default 50, max 200) and `offset`. The response includes `{ transactions: [...], pagination: { total, limit, offset } }`, where `total` MUST reflect the count of rows matching the active filters (not the unfiltered collection), so a client can page through the filtered result without fetching non-matching rows.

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
