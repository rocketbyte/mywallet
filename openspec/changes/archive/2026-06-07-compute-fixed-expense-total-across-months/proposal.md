# compute-fixed-expense-total-across-months

## Why
The dashboard's fixed-expense total currently reflects whatever date range the
balance call uses (the selected period). For recurring costs that is the wrong
shape: the current month is usually mid-flight, so some recurring charges have
not posted yet, and a single past period misses commitments that have recurred
for a while. A better "monthly fixed expenses" figure is the set of recurring
fixed costs that are currently active — drawn from the **previous month** (which
is complete, so it has every established recurring charge) plus any **new** fixed
expense that first appears in the **current month**.

To build that figure without double-counting, the fixed transactions from both
the previous and current month MUST be de-duplicated by their fixed-expense
signature (category, amount, merchant): an expense that recurs in both months is
counted once. The net effect is "all of last month's fixed expenses, plus this
month's new ones." The total stays a backend calculation so every client reads
one authoritative number.

A range-independent figure does not belong on the range-scoped balance response
(every field there should honor the requested range). So the total moves to its
own resource: `GET /api/transactions/fixed-expenses → { total }`. The balance
endpoint drops its `fixedExpenses` field. This keeps each endpoint cohesive,
gives the figure its own cache/invalidation semantics, and leaves room to extend
the fixed-expense resource later (breakdown, item list) without touching balance.

## What changes
- `transactions-api`: REMOVED — the balance response no longer carries a
  `fixedExpenses` field.
- `transactions-api`: ADDED — `GET /api/transactions/fixed-expenses` returns
  `{ total }`, the sum over the **distinct** fixed-expense signatures (category,
  amount, merchant) of the user's fixed (debit, `isFixedExpense`) transactions in
  the previous and current calendar month, each signature counted once. Anchored
  on the server's current date; takes no date-range params.

## Impacted capabilities
- `transactions-api` (REMOVED + ADDED)

## Builds on
- `scope-fixed-expense-window-and-surface-total` (must archive first — this
  MODIFIES the `fixedExpenses` requirement it introduced).

## Cross-repo
Paired with `mintly-app/openspec/changes/compute-fixed-expense-total-across-months/`
(consumer). The backend (producer) introduces the dedicated endpoint and drops
the balance field; the dashboard reads the figure from the new endpoint via its
own TanStack Query. See `openspec.link.json`.

## Out of scope
- Changing the fixed-expense signature itself (still category + amount + merchant;
  note ignored).
- Extending the fixed-expense resource with a breakdown or item list (left as a
  future, non-breaking addition to `{ total }`).
- Any propagation/marking behavior (unchanged).
