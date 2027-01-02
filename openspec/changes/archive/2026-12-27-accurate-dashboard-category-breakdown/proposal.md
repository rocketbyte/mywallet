# accurate-dashboard-category-breakdown

## Why
The dashboard's "spent" card and its Categories breakdown disagreed because they
came from two different computations: the card uses the server balance
aggregate (every row in the period), while the category breakdown was summed on
the client from a separately-fetched, 200-row-capped transactions query. Two
fetches, two roundings, and a row cap mean the donut total can drift from the
card and silently undercount once a period exceeds 200 transactions.

The fix is to give the client the category breakdown from the **same**
aggregation that produces the balance total, so there is a single source of
truth.

## What changes
- `transactions-api`: MODIFIED — `GET /api/transactions/balance` MUST also return
  `byCategory`: the debit totals grouped by category over the same date range,
  sorted by spend descending. The breakdown MUST be computed in the same
  aggregation as the totals and MUST sum to `debits`, so a client can render a
  per-category breakdown that matches the balance exactly without re-aggregating
  or capping rows. The response is also documented with its implemented field
  names (`credits`, `debits`, `balance`, `count`, `byCategory`).

## Impacted capabilities
- `transactions-api` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/accurate-dashboard-category-breakdown/`
(consumer), which sources the dashboard Categories card from `balance.byCategory`
instead of summing capped client rows. Producer ships first. See
`openspec.link.json`.

## Out of scope
- Changing how `credits`/`debits` themselves are computed.
- A per-category breakdown of credits/income (only debit spend is grouped).
- Category normalization on the server (clients still fold synonyms to canonical
  keys for display).
