# add-monthly-recurring-transaction-copy

## Why
Some costs repeat every month with the same shape — rent, a salary deposit, a
fixed transfer. Users want to record such a transaction once, mark it
**recurrent**, and have the system re-create it automatically each month instead
of re-entering it. This is distinct from the existing *fixed-expense* flag (which
only tags/aggregates existing rows): a recurrent transaction generates a brand
new row in the next month.

Each recurrent transaction should reappear **on its own recurrence day** — a
charge dated the 5th last month reappears on the 5th this month — not bunched on
the 1st. So the generation runs **daily**: a single global **Temporal Schedule**
fires every day, and each run copies the previous month's recurrent transactions
whose day-of-month matches that day. Month-length differences are handled by
collapsing days that don't exist this month onto the month's last day (a Jan 29
charge reappears on Feb 28; in a 28-day month, source days 28–31 all land on the
28th). A **parent workflow** fans out over users in pages (bounding its own
history with continue-as-new), and **idempotent activities** copy the matched
rows. Idempotency (a deterministic per-source-per-month dedup key enforced by a
unique index) makes retries and duplicate fires safe.

## What changes
- `transactions-api`: ADDED — transactions carry an `isRecurrent` boolean
  (default `false`), settable via `PATCH /api/transactions/:id` and present in the
  read/write DTOs.
- `recurring-transactions` (new capability): ADDED — a daily Temporal Schedule
  drives a paginated, idempotent copy of every tenant's previous-month recurrent
  transactions whose day-of-month matches the run day (with last-day collapse for
  short months), preserving their attributes and the `isRecurrent` flag so the
  series perpetuates.

See `design.md` for the workflow topology, pagination, idempotency, and scaling
decisions.

## Impacted capabilities
- `transactions-api` (ADDED)
- `recurring-transactions` (ADDED — new capability)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-monthly-recurring-transaction-copy/`
(consumer): the app adds the "Mark as recurrent" option and a row indicator. The
backend (producer) owns the flag and the generation job. See `openspec.link.json`.

## Out of scope
- Arbitrary recurrence rules (weekly, custom day-of-month, end dates). v1 is a
  strict monthly clone of the previous month's recurrent rows.
- Editing a whole series at once (each generated row is independent; unmarking a
  row stops *its* future copies).
- Notifying the user when copies are generated.
