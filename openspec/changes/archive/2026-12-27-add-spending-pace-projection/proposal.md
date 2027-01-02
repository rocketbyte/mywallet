# add-spending-pace-projection

## Why
The "Spent this period" card shows a flat "Daily avg" and a "Remaining" figure,
but neither tells the user whether their *pace* is sustainable. Users want to
know: at my current daily rate of variable (non-fixed) spending, what will I have
spent by the end of the month, and is that on track for my budget? So the card
should replace "Remaining" with a **Projected** total (daily average × the
month's days), and **colour the Daily avg** green / amber / red to show whether
that projection lands under, slightly over, or well over the budget left for
variable spending. These figures must be computed in the backend and honour the
period filter.

## What changes
- `transactions-api`: ADDED — `GET /api/transactions/spending-pace` returns the
  backend-computed pace for a date range: `dailyAverage` (variable spend ÷ days
  elapsed), `projectedExpenses` (daily average × days in month),
  `expectedDailyAverage`, `variableBudget`, and a `status` of
  `under | near | over | none`. Tenant-scoped; honours `startDate`/`endDate`.
- `dashboard`: MODIFIED — the "Spent this period" card MUST show a **Projected**
  stat (from `projectedExpenses`) in place of "Remaining", and MUST colour the
  **Daily avg** value by the backend `status` (green=under, amber=near, red=over,
  neutral when no budget). Values MUST come from the backend, not be recomputed
  on the client.

## Impacted capabilities
- `transactions-api` (ADDED)
- `dashboard` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-spending-pace-projection/`
(consumer). See `openspec.link.json`. See `design.md` for the pace/status model.

## Out of scope
- The headline "spent this period" total, category breakdown, and the Fixed stat.
- Per-category pace; this is a whole-period figure.
