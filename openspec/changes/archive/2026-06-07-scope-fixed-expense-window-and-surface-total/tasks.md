# Tasks — scope-fixed-expense-window-and-surface-total

## Implementation
- [x] Add a `fixedExpenseWindowStart(transactionDate)` date helper (first day of the month two months before the target's month) in `date.utils`.
- [x] `TransactionService.propagateFixedExpense`: constrain the `updateMany` to `transactionDate` within `[windowStart, target.transactionDate]`; target row is already set by the caller's `findOneAndUpdate`.
- [x] `TransactionService.getBalance`: add a `fixedExpenses` facet (sum of `amount` where `transactionType: 'debit'` and `isFixedExpense: true`); include it in `BalanceDTO`.
- [x] Add `fixedExpenses: number` to `BalanceDTO` and document it in the balance OpenAPI JSDoc.

## Tests
- [ ] API test: marking a transaction propagates only to in-window matches; an older same-signature row stays unflagged; the target is always flagged.
- [ ] API test: `GET /balance` returns `fixedExpenses` = sum of in-range flagged debits, and `0` when none.

## Cross-repo handoff
- [ ] Land after `add-fixed-expense-tagging` is archived (this MODIFIES its propagation requirement).
- [ ] Backend deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
