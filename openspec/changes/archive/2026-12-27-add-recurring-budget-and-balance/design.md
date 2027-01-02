# Design — add-recurring-budget-and-balance

## Carry-forward resolution

Persistence stays per-month: one `Budget` row per `(userId, year, month)`. No new rows are pre-created for future months (no unbounded writes, no drift when transactions change).

Read resolution for a target `(year, month)` — default target is the current month in the tenant timezone:

1. Look up the exact row `(userId, year, month)`. If found → it is the effective budget; `isCarriedForward = false`.
2. Otherwise find the most recent row at or before the target, i.e. `max` of rows where `(year < target.year) OR (year == target.year AND month <= target.month)`. If found → build a **derived** payload using that row's `categories[].budgetAmount` and `totalBudget`, but with `id` of the source row, `year`/`month` set to the **target**, and `isCarriedForward = true`.
3. If no row exists at all → `{ budget: null }` (HTTP 200), unchanged.

Spent is always computed for the **target** month from `transactions` (debits only), regardless of which row supplied the limits. So a carried-forward budget shows the new month's spending against last month's plan.

Editing: `POST /api/budgets` (upsert by `(year, month)`) and `PATCH /api/budgets/:id` write a real row for that month. Because resolution picks the most recent row ≤ target, persisting the current month makes it the new base that future months carry forward from. This satisfies "save once, applies to following months" without a separate template entity.

### Why not a single recurring template entity?
A template would be a cleaner model in isolation but a larger migration (new collection, dual-read during transition) and it loses cheap month-over-month history that the analysis capabilities already read from per-month rows. Carry-forward over existing per-month rows is the minimal change that delivers the behaviour.

## Balance field

`balance = round2(totalBudget − totalSpent)`. It is the remaining plan, can go negative (overspent), and is recomputed on every read because `totalSpent` is recomputed on every read. It is distinct from the transactions ledger balance (`credits − debits`); naming is `balance` within the budget payload context only.

## DTO shape (budgets)

```jsonc
{
  "id": "string",
  "userId": "string",
  "year": 2026,
  "month": 6,
  "periodStart": "2026-06-01",
  "periodEnd": "2026-06-30",
  "isCarriedForward": true,
  "totalBudget": 3800,
  "totalSpent": 1240.5,
  "balance": 2559.5,
  "limitAmount": 3800,            // kept as alias of totalBudget for back-compat with existing clients
  "categories": [
    { "category": "Food", "budget": 500, "spent": 220, "transactionCount": 7 }
  ]
}
```

`limitAmount` is retained as an alias of `totalBudget` so existing mintly-app code keeps working during rollout; new code reads `totalBudget`/`balance`.

## Backward compatibility
- Existing `GET /budgets/current` consumers that only read `categories` + `limitAmount` are unaffected (those fields persist).
- The only behavioural change visible to old clients is that `current` now returns a (carried-forward) budget where it previously returned `null` — which is the intended improvement.
