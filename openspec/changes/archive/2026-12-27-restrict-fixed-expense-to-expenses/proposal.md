# restrict-fixed-expense-to-expenses

## Why
A "fixed expense" is, by definition, an expense — a recurring *cost*. Income
(credit) transactions like a salary deposit or a refund are not costs, so marking
them as fixed expenses is meaningless and pollutes the fixed-expense total. Today
nothing stops a credit from being flagged: the API accepts `isFixedExpense` on
any transaction, and propagation/ingestion-inheritance match on
category+amount+merchant without regard to direction. The flag must be restricted
to debit (expense) transactions everywhere it can be set.

## What changes
- `transactions-api`: ADDED — `isFixedExpense` MUST be `true` only on debit
  transactions. `POST /api/transactions` and `PATCH /api/transactions/:id` MUST
  reject (HTTP 400) any attempt to set `isFixedExpense: true` on a transaction
  that is (or becomes) a credit. Fixed-expense **propagation** and **ingestion
  inheritance** MUST never flag credit transactions.
- `transactions-list`: ADDED — the per-row options sheet MUST NOT offer the
  "Mark as fixed expense" toggle for income rows (the recurrent toggle is
  unaffected — recurring income is still valid).

## Impacted capabilities
- `transactions-api` (ADDED)
- `transactions-list` (ADDED)

## Cross-repo
Paired with `mintly-app/openspec/changes/restrict-fixed-expense-to-expenses/`
(consumer). The backend (producer) enforces the rule; the app hides the option so
the user never hits the rejection. See `openspec.link.json`.

## Out of scope
- The **recurrent** flag — recurring income (e.g. a salary) is legitimate and
  stays available on income rows.
- Retroactively unflagging any credits already marked (there should be none in
  practice, since the fixed-expense total only ever summed debits).
