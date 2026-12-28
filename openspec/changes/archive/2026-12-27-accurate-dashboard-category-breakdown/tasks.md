# Tasks — accurate-dashboard-category-breakdown (producer / mywallet)

## Implementation
- [x] `BalanceDTO`: add `byCategory: { category, spent }[]`.
- [x] `TransactionService.getBalance`: compute totals and the debit-by-category breakdown in one `$facet` aggregation; leave `byCategory.spent` unrounded so it sums exactly to `debits`; map a missing category to `other`.
- [x] Document `byCategory` in the `/transactions/balance` OpenAPI JSDoc.

## Tests
- [ ] API test: `byCategory` sums to `debits` for a mixed-category range.
- [ ] API test: a period with >200 debits still returns a complete `byCategory` (no cap).
- [ ] API test: empty range returns `byCategory: []`.

## Cross-repo handoff
- [ ] Producer deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
