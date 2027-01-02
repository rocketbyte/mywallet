# exclude-fixed-from-daily-average

## Why
The dashboard's "Daily avg" divides the period's total expenses by the days
elapsed. But that lumps in fixed costs (rent, subscriptions), which don't vary
day to day — so the figure doesn't reflect the user's real *discretionary* daily
burn rate. The average should be based only on **variable (non-fixed) expenses**,
so a user can see what they're actually spending each day on top of their fixed
commitments. The expense total must be computed in the backend from the filtered
period (not summed client-side), and the average reflects the month's progress
(e.g. on day 7 it divides by 7).

## What changes
- `transactions-api`: ADDED — `GET /api/transactions/balance` returns a
  `variableExpenses` total: the sum of debit (expense) transactions in the
  requested range whose `isFixedExpense` is not `true`. Tenant-scoped and computed
  in the same aggregation as the other period totals, so it honors the same
  date-range filters.
- `dashboard`: MODIFIED — the "Daily avg" stat MUST be computed from the
  backend's `variableExpenses` (period's non-fixed expenses) divided by the days
  elapsed in the period, not from the all-in expense total. It MUST NOT be
  recomputed from individual transactions client-side.

## Impacted capabilities
- `transactions-api` (ADDED)
- `dashboard` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/exclude-fixed-from-daily-average/`
(consumer). The backend (producer) adds the `variableExpenses` field; the app
divides it by days elapsed for the daily average. See `openspec.link.json`.

## Out of scope
- Changing the headline "spent this period" total or the category breakdown (they
  still include all expenses).
- The fixed-expense summary figure (separate, rolling two-month endpoint).
