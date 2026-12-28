# scope-fixed-expense-window-and-surface-total

## Why
The first fixed-expense change (`add-fixed-expense-tagging`) propagates the flag
to *every* transaction sharing a signature, across the user's entire history.
That is too broad: marking this month's rent retroactively flags a charge from a
year ago that may not even be the same recurring commitment. In practice a "fixed
expense" is a recent, repeating cost, so propagation should be bounded to a short
recent window around the transaction the user marks.

Separately, once transactions are flagged, users want to *see* what their fixed
costs add up to. The dashboard's "Spent this period" card already shows
period-derived stats (remaining, daily average); it should also show the total of
fixed expenses in the period so the user understands how much of their spend is
committed/recurring. That total MUST be computed on the backend (same place the
period balance is aggregated) so every client reads one authoritative number.

## What changes
- `transactions-api`: MODIFIED — fixed-expense propagation is bounded to a
  **3-month trailing window** anchored on the marked transaction's date: matches
  are limited to transactions dated from the first day of the month two months
  before the marked transaction's month, through the marked transaction's date
  (e.g. a transaction dated Jun 6 ⇒ window Apr 1 → Jun 6). The matching signature
  is unchanged (`category`, `amount`, `merchant`). The marked transaction itself
  is always updated regardless of the window.
- `transactions-api`: ADDED — `GET /api/transactions/balance` returns a
  `fixedExpenses` total: the sum of debit transactions in the range whose
  `isFixedExpense` is `true`. It is tenant-scoped and computed in the same
  aggregation as the other period totals.

## Impacted capabilities
- `transactions-api` (MODIFIED + ADDED)

## Builds on
- `add-fixed-expense-tagging` (must archive first — this change MODIFIES the
  "Fixed-expense group propagation" requirement it introduces).

## Cross-repo
Paired with `mintly-app/openspec/changes/scope-fixed-expense-window-and-surface-total/`
(consumer). The backend (producer) ships the windowed propagation and the
`fixedExpenses` total first so the dashboard stat is always backed by a real
number. See `openspec.link.json`.

## Out of scope
- Configurable window length — the 3-month trailing window is fixed.
- Changing the matching signature (note is still not part of it).
- Any budgeting/alerting that reasons about the fixed-expense total beyond
  displaying it.
