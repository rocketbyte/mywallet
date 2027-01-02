# base-variable-budget-on-fixed-total

## Why
The spending-pace `variableBudget` (which drives `expectedDailyAverage`, the
green threshold, and the daily-avg colour) currently subtracts only the *in-range*
fixed expenses (`debits − variableExpenses`) from the budget. That undercounts a
user's true fixed commitment early in the month: a recurring charge that hasn't
posted yet this month is known from the previous month but isn't in the in-range
sum, so the variable budget — and the "max daily average" target — comes out too
high. The fixed amount subtracted should be the same recurring fixed-expense
total used for the projection (`computeFixedExpensesTotal`, the deduped
previous+current-month figure that determines what is fixed).

## What changes
- `transactions-api`: MODIFIED — `variableBudget` MUST be `max(0, budget −
  fixedExpenses)`, where `fixedExpenses` is the recurring fixed-expense total
  (previous+current month, deduped) — the same value added to `projectedExpenses`
  — instead of the in-range `debits − variableExpenses`. `expectedDailyAverage`
  and `status` follow from the corrected `variableBudget`.

## Impacted capabilities
- `transactions-api` (MODIFIED)

## Cross-repo
None — backend-only. The dashboard already consumes `expectedDailyAverage`,
`variableBudget`, and `status` unchanged; only their values become correct.

## Out of scope
- Frontend changes; the response shape is unchanged.
- The projection formula (already uses the rolling fixed total).
