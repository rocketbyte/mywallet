# Tasks — add-recurring-budget-and-balance

## Implementation
- [x] Add carry-forward resolution to `BudgetService`: a private `resolveEffective(userId, year, month)` that returns `{ doc, isCarriedForward, year, month }` per the design (exact row, else most-recent ≤ target, else null).
- [x] Recompute `spentAmount`/`transactionCount` per category for the target month on every read; compute `totalSpent` and `balance = totalBudget − totalSpent`.
- [x] Extend `BudgetDTO` with `year`, `month`, `isCarriedForward`, `totalBudget`, `totalSpent`, `balance`; keep `limitAmount` as an alias of `totalBudget`.
- [x] `GET /api/budgets/current` returns the effective (possibly carried-forward) budget; still `{ budget: null }` when the user has never set any budget.
- [x] Ensure `POST /api/budgets` upsert and `PATCH /api/budgets/:id` set `totalSpent`/`balance` in their responses too (reuse the same DTO builder).
- [x] On upsert/update, when an explicit `limitAmount` is provided, keep it as `totalBudget` and clamp each category `budgetAmount` to `[0, limitAmount]` before persisting.
- [ ] Update `@openapi` annotations for all three budget routes to document the new fields and carry-forward behaviour.

## Tests
- [ ] Carry-forward: given a May budget and no June row, `getCurrent` in June returns May's limits with `isCarriedForward: true`, `year/month` = June, and spent computed from June transactions.
- [ ] Override base: after persisting a June budget, `getCurrent` returns it with `isCarriedForward: false`.
- [ ] Balance: `balance === totalBudget − totalSpent`, including a negative (overspent) case.
- [ ] Never-set user: `getCurrent` returns `{ budget: null }`.
- [ ] Spent backfill on create still works (existing baseline scenario).
- [ ] Explicit cap: posting `limitAmount: 4000` with categories summing to `2600` yields `totalBudget: 4000`.
- [ ] Clamp: posting `limitAmount: 1000` with a `Food` limit of `1500` persists `Food.budgetAmount: 1000`.

## Cross-repo handoff
- [ ] Deploy backend before merging the mintly-app consumer change (new fields are additive, so order is safe but verify `current` carry-forward in staging first).
- [ ] Archive both change folders together once applied.
