# include-fixed-in-projected-spend

## Why
The spending-pace "Projected" figure currently shows only projected *variable*
spend (daily average × days in month). But the real projected month-end spend
also includes the user's committed fixed costs. So the projection should add the
existing fixed-expense total — giving the user a realistic "this is what you'll
have spent by month end" number — while the Daily-avg colour keeps reflecting the
*variable* pace (the daily rate it measures).

## What changes
- `transactions-api`: MODIFIED — `GET /api/transactions/spending-pace`
  `projectedExpenses` MUST be `(dailyAverage × daysInMonth) + fixedExpenses`,
  where `fixedExpenses` is the same fixed-expense total served by
  `GET /api/transactions/fixed-expenses` (reused, no new query). The `status`
  (daily-avg colour) MUST remain based on the variable projection vs the variable
  budget — it is unchanged.
- `dashboard`: MODIFIED — the "Projected" stat now reflects projected variable
  spend plus fixed costs (no client code change; the field meaning is updated).

## Impacted capabilities
- `transactions-api` (MODIFIED)
- `dashboard` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/include-fixed-in-projected-spend/`
(consumer). Backend changes the value; the app already renders `projectedExpenses`.
See `openspec.link.json`.

## Out of scope
- Changing the daily-avg colour/status thresholds (still variable-pace based).
- Re-deriving the fixed total differently — it reuses the existing computation.
