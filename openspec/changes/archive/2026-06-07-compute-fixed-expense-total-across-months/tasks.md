# Tasks — compute-fixed-expense-total-across-months

## Implementation
- [x] `TransactionService.computeFixedExpensesTotal(userId)`: aggregate the user's `debit` + `isFixedExpense` transactions dated in the previous-or-current calendar month (anchored on `now`), group by signature (`category`, `amount`, `merchant`) to dedupe, then sum the distinct signatures' amounts.
- [x] Expose it via `TransactionService.getFixedExpensesSummary(userId) → { total }`; remove `fixedExpenses` from `getBalance`/`BalanceDTO`; add `FixedExpensesSummaryDTO`.
- [x] Add `TransactionController.getFixedExpensesSummary` + `GET /transactions/fixed-expenses` route, registered before `/:id` so it is not shadowed; document it in OpenAPI JSDoc and drop `fixedExpenses` from the balance JSDoc.

## Tests
- [ ] API test: an expense flagged fixed in both previous and current month contributes once to `total`.
- [ ] API test: a new fixed expense in the current month (absent last month) is added on top of last month's total; `0` when none.
- [ ] API test: `GET /transactions/fixed-expenses` is not shadowed by `/:id`; balance no longer returns `fixedExpenses`.

## Cross-repo handoff
- [ ] Land after `scope-fixed-expense-window-and-surface-total` is archived (this REMOVES the `fixedExpenses` balance requirement it introduced).
- [ ] Backend deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
