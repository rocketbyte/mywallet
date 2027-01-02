# Transactions API — Delta

## ADDED Requirements

### Requirement: Recurring group surface
`GET /api/transactions/recurring` MUST return the recurring groups inferred for the caller's tenant as `{ groups: [{ id, merchant, cadence, lastSeen, nextExpected, currency, averageAmount, transactions: [...transactionId] }] }`. `cadence` MUST be one of `weekly`, `monthly`, `quarterly`, `yearly`, or `irregular`.

#### Scenario: User has a Netflix subscription history
- **Given** the user has paid Netflix $15.99 on the 14th of each month for the last 6 months
- **When** they call `GET /api/transactions/recurring`
- **Then** the response includes a group with `merchant: "Netflix"`, `cadence: "monthly"`, `averageAmount: 15.99`, and `nextExpected` set to the 14th of the upcoming month

## MODIFIED Requirements

### Requirement: List with filters
`GET /api/transactions` MUST return the caller's transactions, sorted by `transactionDate` descending. Supported filters: `category`, `search` (text match on `merchant`), `startDate`, `endDate`, and a new `recurringGroupId` filter that scopes to a single group. Pagination via `limit` (default 50, max 200) and `offset`. Response includes `{ transactions: [...], pagination: { total, limit, offset } }`. Each transaction object MUST include `recurringGroupId` (string or null).

#### Scenario: Filter by recurring group
- **Given** a user has a Netflix recurring group with id `rg_netflix_abc`
- **When** they call `GET /api/transactions?recurringGroupId=rg_netflix_abc`
- **Then** the response contains only Netflix transactions belonging to that group
