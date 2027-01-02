# Tasks — server-side-transaction-filtering (producer / mywallet)

## Implementation
- [x] Add a `{ userId, category, transactionDate: -1 }` compound index to the Transaction model for category-filtered, date-sorted listing.
- [x] Confirm `TransactionService.list` applies `category` (exact), `search` (regex on merchant + note), and `startDate`/`endDate` (utcDayRange) in the query, and that `pagination.total` is `countDocuments(query)` over the filtered set. (Already implemented — no code change needed beyond the index.)

## Migration
- [ ] Build the new index per environment: a backend restart (autoIndex) creates it, or run `npx tsx scripts/drop-stale-transaction-indexes.ts` (its `syncIndexes()` adds model-defined indexes).

## Tests
- [ ] API test: `GET /transactions?search=<term>` returns rows matching either merchant or note.
- [ ] API test: `GET /transactions?category=groceries` returns only that category with `pagination.total` = filtered count.
- [ ] API test: `GET /transactions?startDate&endDate` bounds transactionDate inclusively.

## Cross-repo handoff
- [ ] Producer deploy (incl. index) MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
