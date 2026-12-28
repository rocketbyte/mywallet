# Tasks — add-fixed-expense-tagging

## Implementation
- [x] Add `isFixedExpense: boolean` to the Transaction Mongoose model (default `false`) and index `{ userId, category, amount, merchant }` to support signature lookups.
- [x] Add `isFixedExpense` to `TransactionDTO` and surface it from `toDTO`.
- [x] Add `isFixedExpense?: boolean` to `CreateTransactionInput`.
- [x] `TransactionService.update`: when `isFixedExpense` is present, propagate the value to the target's fixed-expense signature group (`{ userId, category, amount, merchant }`) via a single `updateMany`; otherwise behave as before.
- [x] Validate `isFixedExpense` is a boolean in the create/update handler (reject non-boolean with HTTP 400).
- [x] Document `isFixedExpense` in the PATCH/POST OpenAPI JSDoc.

## Tests
- [ ] API test: `PATCH /:id { isFixedExpense: true }` on one of three same-signature rows marks all three; response shows `isFixedExpense: true`.
- [ ] API test: `PATCH /:id { isFixedExpense: false }` clears the whole group.
- [ ] API test: propagation does not touch another user's matching transaction, nor a non-matching (different amount/merchant) row.

## Cross-repo handoff
- [ ] Backend deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
