# Transactions API — Delta

## MODIFIED Requirements

### Requirement: Balance endpoint
`GET /api/transactions/balance` MUST accept an optional date range (`startDate`, `endDate`) and MUST return `{ credits, debits, balance, count, byCategory }` aggregated from the caller's transactions in that range (`balance` = `credits − debits`). `byCategory` MUST be the debit totals grouped by category over the same range, sorted by spend descending, and MUST be computed in the same aggregation as the totals so it sums to `debits`. This lets a client render a per-category spending breakdown that matches the balance total exactly, without separately fetching, re-aggregating, or capping rows.

#### Scenario: Balance includes a matching category breakdown
- **Given** May 2026 debits of $1,800 made up of $1,000 food and $800 transport
- **When** the user calls `GET /api/transactions/balance?startDate=2026-05-01&endDate=2026-05-31`
- **Then** the response includes `debits: 1800` and `byCategory: [ { category: "food", spent: 1000 }, { category: "transport", spent: 800 } ]`, and the `byCategory` `spent` values sum to `debits`

#### Scenario: Breakdown is not capped by row count
- **Given** a period with more than 200 debit transactions
- **When** the user calls `GET /api/transactions/balance` for that period
- **Then** `byCategory` reflects every debit in the range (it is a server aggregation, not a paged row fetch) and still sums to `debits`
