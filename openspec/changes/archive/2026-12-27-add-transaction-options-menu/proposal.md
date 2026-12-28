# add-transaction-options-menu

## Why
Each transaction row currently exposes a single inline action: a delete (trash)
button. Correcting a transaction is the most common curation need — the AI
extractor sometimes mislabels a transaction's direction (income vs expense) or
puts it in the wrong category — yet today the only way to fix either is to delete
the row and re-enter it by hand. We want to surface those quick corrections
directly on the row through a compact "more options" affordance, with delete
demoted to one option among several.

Two of those actions need a stable backend contract:

1. **Change transaction type** (income ⇄ expense). The domain stores
   `transactionType ∈ {debit, credit}`. The current `PATCH` handler only
   understands a derived `isIncome` boolean and silently ignores
   `transactionType`, even though the published spec already lists
   `transactionType` as an accepted field. This is spec/code drift that makes a
   clean "mark as income/expense" action impossible to implement correctly.
2. **Change category** from the list of *supported* categories. The canonical
   category taxonomy is the system's shared contract, but no endpoint exposes it
   — clients have to hard-code it. The backend should own and serve the list so
   the picker can never drift from what the API will accept.

## What changes
- `transactions-api`: ADDED — `GET /api/transactions/categories` returns the
  canonical, supported category taxonomy as `{ categories: [{ key, label }] }`,
  ordered for display. This is the authoritative list a client offers in a
  category picker and the set of values the write endpoints accept.
- `transactions-api`: MODIFIED — `PATCH /api/transactions/:id` MUST honor a
  `transactionType ∈ {debit, credit}` field directly (not only the legacy
  `isIncome` boolean), and MUST reject an unknown `category` or an invalid
  `transactionType` with HTTP 400 instead of persisting it.
- `transactions-api`: MODIFIED — `POST /api/transactions` MUST likewise reject an
  unknown `category` or invalid `transactionType` with HTTP 400.

## Impacted capabilities
- `transactions-api` (ADDED + MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-transaction-options-menu/`
(consumer). The backend (producer) ships first so the frontend's options menu is
always backed by a real categories endpoint and a `transactionType`-aware patch.
See `openspec.link.json`.

## Out of scope
- New category *members* beyond the canonical taxonomy — the list is served, not
  expanded.
- Per-transaction history / audit log of manual edits.
- Bulk edit (multi-select) of category or type. This change is per-row.
- Re-running AI extraction when a user overrides type or category.
