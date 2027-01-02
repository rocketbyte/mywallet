# Tasks — expand-transaction-list-filters

## Implementation
- [x] Extend `TransactionFilters` (`packages/backend-apis/src/types/transaction.types.ts`) with optional `isFixedExpense?: boolean` and `isRecurrent?: boolean`.
- [x] Parse `isFixedExpense`/`isRecurrent` query params in `transaction.controller.ts` list handler: absent → undefined, `"true"`/`"false"` → boolean, anything else → HTTP 400 with the standard error envelope (`boolParam` in `request.utils.ts`).
- [x] Apply the parsed flags to the Mongo query in `transaction.service.ts` (equality on the stored field) so both the page query and the `total` count use the same filter.
- [x] Confirm rows persisted before the flags existed (missing field) are treated as `false` for filtering (`false` filter uses `$ne: true`).

## Tests
- [x] Unit: param parsing (absent / true / false / invalid → 400).
- [x] Integration: `isFixedExpense=true` and `isRecurrent=true` return only flagged rows with correct `pagination.total`, combine with `category` + date range, and never cross tenants (`transaction.flag-filters.test.ts`).

## Cross-repo handoff
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
