# server-side-transaction-filtering

## Why
The transactions screen fetches the tenant's rows in pages and then filters them
in the client (date scope, category, search). To find matches the app often has
to pull pages of rows the user will never see — wasted bandwidth, redundant
round-trips on scroll, and more data held in memory — and a category or text
filter can appear "empty" simply because the matching rows live on a page that
hasn't been fetched yet.

The list endpoint already accepts `category`, `search`, `startDate`, and
`endDate`, so the server can return exactly the matching page. This change pins
that contract down as the authoritative, server-side filter surface the client
relies on, fixes a spec/code drift in what `search` matches, and adds an index so
the new category-filtered access pattern stays fast.

## What changes
- `transactions-api`: MODIFIED — `GET /api/transactions` is the authoritative
  server-side filter surface. `search` MUST match the caller's `merchant` AND
  `note` (case-insensitive substring), not merchant alone. `category` is an exact
  match on the stored category key; `startDate`/`endDate` bound `transactionDate`
  inclusively. The endpoint MUST return only matching rows with a
  `pagination.total` reflecting the filtered set, so clients can filter and
  paginate entirely server-side without over-fetching.
- Indexing (implementation): add a `{ userId, category, transactionDate desc }`
  compound index so a category-filtered, date-sorted listing is served from the
  index.

## Impacted capabilities
- `transactions-api` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/server-side-transaction-filtering/`
(consumer), which sends the active filters to this endpoint and removes its
client-side filtering. Producer ships first so the client can rely on
`search` matching note as well. See `openspec.link.json`.

## Out of scope
- Full-text / fuzzy search (the match stays a case-insensitive substring).
- Server-side grouping or aggregation for the list (day grouping and per-day
  totals remain a client presentation concern over the returned rows).
- Changing pagination defaults or the response shape.
