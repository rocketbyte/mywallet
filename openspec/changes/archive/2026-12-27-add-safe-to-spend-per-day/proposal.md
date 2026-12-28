# add-safe-to-spend-per-day

## Why
The Daily-avg figure and its variance judge the *past* (a to-date average that is
noisy early in the month). The single most useful, least-alarming number for a
user mid-month is forward-looking: "how much can I still spend per day and stay on
budget?" This adapts automatically as the month progresses and tells the user what
to do rather than grading what they've done — the approach budgeting tools like
YNAB use. We surface it in the Daily-avg explanation as concrete guidance.

## What changes
- `transactions-api`: ADDED — the spending-pace response includes
  `safeToSpendPerDay`: the variable budget still available divided by the days
  remaining in the month — `max(0, variableBudget − variableExpenses) ÷
  max(1, daysInMonth − daysElapsed)`. It MUST be `null` when no budget is set.
- `dashboard`: MODIFIED — the Daily-avg explanation's dynamic line MUST present
  this go-forward guidance ("you can still spend up to $X/day for the rest of the
  month and stay on budget"), replacing the flat target line; when the variable
  budget is exhausted it MUST say so; omitted when there is no budget.

## Impacted capabilities
- `transactions-api` (ADDED)
- `dashboard` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-safe-to-spend-per-day/` (consumer).
See `openspec.link.json`.

## Out of scope
- Changing the colour/status or the variance %.
- A separate on-card stat for it (kept in the explanation for now).
