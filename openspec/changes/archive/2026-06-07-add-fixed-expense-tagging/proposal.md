# add-fixed-expense-tagging

## Why
Recurring fixed costs — rent, a streaming subscription, a gym membership — show
up every month as separate transactions with the same merchant, amount, and
category. Users want to flag these as **fixed expenses** so they stand out in the
list (and, later, can be reasoned about for budgeting). Today there is no way to
mark a transaction as fixed, and no contract for persisting or returning such a
flag.

Because a fixed expense is inherently *recurring*, marking one occurrence should
mark them all: when a user taps "Mark as fixed expense" on this month's Netflix
charge, every other Netflix charge that shares the same signature should pick up
the flag too, without the user re-tagging each month's row by hand. That
propagation is a server-side data operation over the caller's own transactions,
so it belongs in the backend, behind the existing `PATCH` contract.

## What changes
- `transactions-api`: ADDED — transactions carry an `isFixedExpense` boolean
  (default `false`) that is persisted and returned on every transaction in read
  and write responses.
- `transactions-api`: MODIFIED — `PATCH /api/transactions/:id` accepts an
  `isFixedExpense` boolean. Setting it MUST propagate the same value to every
  other transaction owned by the caller that shares the target's fixed-expense
  signature (same `category`, same `amount`, same `merchant`), so the whole
  recurring group is marked (or unmarked) in one call. Propagation MUST be
  scoped to the caller's tenant and MUST be idempotent.

## Impacted capabilities
- `transactions-api` (ADDED + MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-fixed-expense-tagging/` (consumer).
The backend (producer) ships first so the frontend's "Mark as fixed expense"
option is always backed by a real `isFixedExpense` field and group propagation.
See `openspec.link.json`.

## Out of scope
- Budgeting or analysis logic that *uses* the fixed-expense flag (alerts,
  projected monthly fixed cost, etc.). This change only records and surfaces the
  flag.
- Auto-detecting recurring expenses without a user marking one first.
- Matching across differing amounts (e.g. a subscription whose price changed) or
  fuzzy merchant matching — the signature is an exact match on the three fields.
- Re-running AI extraction when the flag is toggled.
