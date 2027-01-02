# add-recurring-budget-and-balance

## Why
Today a `Budget` exists only for the exact `(userId, year, month)` it was created for. `GET /api/budgets/current` returns `{ budget: null }` the moment a new month starts, even though the user already told us what their monthly plan is. Users expect to configure their budget **once** and have it keep applying month after month until they change it. The current behaviour forces a fresh setup every month and makes the dashboard's budget glance go blank on the 1st.

Separately, the dashboard renders a "balance" (how much of the plan is left) but derives it client-side from a hardcoded `3800` default and an ad-hoc `budgetLimit - totalSpent`. The remaining-budget figure is a budget concept and MUST come from the budget capability so every client computes it identically.

This change makes the monthly budget **carry forward** to following months and makes **remaining balance a first-class, server-computed field** of the budget payload.

## What changes
- `budgets`: MODIFIED — `GET /api/budgets/current` MUST resolve an **effective budget** by carry-forward: return the current month's row if it exists, otherwise the most recent prior month's limits with `spentAmount`/`transactionCount` recomputed for the current month (a derived, not persisted, payload). Editing/creating any month upserts that month and becomes the new carry-forward base for later months.
- `budgets`: MODIFIED — the budget payload MUST expose a server-computed `balance = totalBudget − totalSpent` (remaining plan) alongside `totalBudget` and `totalSpent`. Spent totals MUST be recomputed on read so `balance` is always live.
- `budgets`: MODIFIED — the response MUST carry an `isCarriedForward` boolean and the `year`/`month` the effective budget applies to, so clients can show "carried from <prior month>" affordances and offer to persist it for the new month.
- `budgets`: ADDED — an explicit `limitAmount` is authoritative as `totalBudget` (the user's manual cap, independent of the category sum) and is the upper bound for every category limit: the server clamps any category limit above the cap down to it. This backs the frontend's "manual total is the slider max (min 0)" model.

## Impacted capabilities
- `budgets` (MODIFIED)

## Cross-repo
- Paired consumer change in `mintly-app` (`add-recurring-budget-and-balance`): slider-based budget configuration screen (web + mobile), persistence wiring, and a balance-from-budget dashboard glance.

## Out of scope
- Multi-currency aggregation (still one currency per tenant; carried over from the baseline budgets spec).
- Per-category recurring overrides distinct from the whole-budget carry-forward — the whole budget carries as a unit.
- Weekly/custom budget periods. v1 carry-forward is monthly only; the UI period chips beyond "Monthly" remain non-functional and are not introduced here.
- Changing how the transactions `GET /api/transactions/balance` (credits/debits/net) endpoint works — that remains an income/expense ledger figure, distinct from the budget's remaining balance.
