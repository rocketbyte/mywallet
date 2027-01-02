# expand-transaction-list-filters

## Why
The transactions list can already be scoped server-side by category, search
text, and date range, but not by the two curation flags users actively maintain:
`isFixedExpense` and `isRecurrent`. A user who wants to review "just my fixed
costs" or "just my recurring charges" has no way to ask for them — the flags are
visible as row indicators but not filterable. Since
`server-side-transaction-filtering` made `GET /api/transactions` the
authoritative filter surface, the new flag filters must live there too so
pagination and totals stay correct.

## What changes
- `transactions-api`: MODIFIED — `GET /api/transactions` additionally accepts
  optional boolean filters `isFixedExpense` and `isRecurrent` (`true`/`false`).
  Each, when present, restricts the result to rows whose stored flag equals the
  requested value; they combine with each other and with the existing filters.
  Any other value MUST be rejected with HTTP 400. `pagination.total` reflects
  the flag-filtered set.

The frontend's companion request — a "Last month" (previous calendar month)
date-range option — needs **no backend change**: the existing
`startDate`/`endDate` parameters already express it. It is specced only on the
consumer side.

## Impacted capabilities
- `transactions-api` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/expand-transaction-list-filters/`
(consumer), which adds the transaction-type filter pill (fixed / recurrent) and
the "Last month" date option. Producer ships first so the client can rely on the
flag query params. See `openspec.link.json`.

## Dependencies
Builds on the pending `server-side-transaction-filtering` change, whose
MODIFIED "List with filters" wording this delta extends. Archive that change
before (or together with) this one.

## Out of scope
- Exposing flag value `false` as a UI filter (the API supports it; the client
  only offers "fixed only" / "recurrent only").
- New indexes — the flag filters ride the existing user/date/category compound
  indexes; revisit only if measurements show a problem.
- Any change to the balance, fixed-expenses summary, or dashboard endpoints.
