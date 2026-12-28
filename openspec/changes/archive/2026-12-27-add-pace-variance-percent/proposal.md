# add-pace-variance-percent

## Why
The Daily-avg colour tells the user whether they're over or under their budgeted
daily rate, but not by *how much*. In financial terms that gap is a **budget
variance** (favorable when under, unfavorable when over). Surfacing it as a signed
percentage in the card header — e.g. "+20%" (over) or "−12%" (under), in the same
colour as the daily-average value — gives an at-a-glance read of how far off pace
the user is.

## What changes
- `transactions-api`: ADDED — the spending-pace response includes `variancePct`:
  the signed percentage difference between the daily average and the expected
  (budgeted) daily average — `(dailyAverage − expectedDailyAverage) /
  expectedDailyAverage × 100`, rounded to a whole number. It MUST be `null` when
  there is no meaningful target (no budget, or zero variable budget).
- `dashboard`: MODIFIED — the "Spent this period" card MUST show this variance in
  its header area (under the days-left indicator) as a signed percentage (`+N%`
  over, `−N%` under, `0%` on target), coloured the same as the daily-average
  value. It MUST be hidden when `variancePct` is null.

## Impacted capabilities
- `transactions-api` (ADDED)
- `dashboard` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-pace-variance-percent/` (consumer).
See `openspec.link.json`.

## Out of scope
- Changing the colour bands or thresholds.
- A variance for the Projected or Fixed stats.
