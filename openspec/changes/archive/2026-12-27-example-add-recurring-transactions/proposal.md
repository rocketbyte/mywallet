# Add recurring-transaction detection

> Example change folder — illustrates the proposal/delta/tasks shape. Delete or replace when you draft your first real change.

## Why
Users repeatedly see the same monthly charge (Netflix, rent, gym) and ask "is this normal?" The system has all the data to know — same merchant, same approximate amount, same day-of-month — but currently treats each one as a fresh transaction. Surfacing these as "recurring" lets the dashboard answer "what does next month look like already" and lets the budget capability pre-allocate spend.

## What changes
- **transactions-api**: a transaction MAY carry a `recurringGroupId`; a new endpoint `GET /api/transactions/recurring` returns the inferred groups.
- **transaction-pipeline**: after `storeTransaction`, run a `linkRecurringGroup` activity that looks back 90 days for matching prior transactions and assigns or creates a group id.
- **dashboard** (frontend): the dashboard's recent activity MUST visually mark rows that belong to a recurring group.

## Impacted capabilities
- `transactions-api` (MODIFIED + ADDED)
- `transaction-pipeline` (ADDED)
- Frontend: `dashboard`, `transactions-list` (MODIFIED)

## Out of scope
- Surface recurring totals in budgets (separate change).
- User-driven "merge these into one recurring group" UI (separate change).

## Cross-repo
Paired with `mintly-app/openspec/changes/example-add-recurring-transactions/`.
