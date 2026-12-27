# recurring-transactions Specification

## Purpose
TBD - created by archiving change add-monthly-recurring-transaction-copy. Update Purpose after archive.
## Requirements
### Requirement: Daily generation schedule
The system MUST run a single global job **once per day** that generates each
tenant's recurrent transactions due that day. The job MUST be orchestrated by
Temporal (a Schedule driving a durable workflow) so it survives restarts and is
retried on failure. Concurrent runs MUST NOT overlap.

#### Scenario: Job fires each day
- **Given** the schedule is registered
- **When** a new day begins
- **Then** a workflow run starts that targets that day and reads matching recurrent transactions from the previous month

### Requirement: Recurrent rows are copied on their recurrence day
The system MUST, on each run day `D` of the current (target) month, copy into the
current month every transaction marked `isRecurrent` (for each tenant) whose date
in the **previous calendar month** falls on **day `D`**. When `D` is the last day
of the current month, previous-month recurrent transactions on **any later day**
(`> D`, i.e. days that do not exist this month) MUST also be copied that day,
collapsing onto the last day. A day with no corresponding previous-month day
(e.g. the 30th when the previous month is February) MUST copy nothing.

Each copy MUST preserve the source's attributes (amount, merchant, category,
subcategory, transaction type, note, currency, and the `isFixedExpense` flag) and
MUST itself be marked `isRecurrent` so the series continues. The copy's date MUST
be the source's day-of-month placed in the current month, clamped to the current
month's last valid day.

#### Scenario: A recurrent charge reappears on its day
- **Given** a user has a transaction "Rent" 1200 dated May 5 marked `isRecurrent: true`
- **When** the run on June 5 executes
- **Then** a new "Rent" 1200 transaction dated June 5 exists, marked `isRecurrent: true`, preserving the source's category and other attributes

#### Scenario: Short month collapses later days onto the last day
- **Given** a user has recurrent transactions dated Jan 28, Jan 29, Jan 30, and Jan 31
- **When** the run on February 28 (the last day of February) executes
- **Then** all four are copied as February 28 transactions, marked `isRecurrent: true`

#### Scenario: A single later day is clamped
- **Given** a recurrent transaction dated Jan 29
- **When** the run on the last day of February executes
- **Then** the generated copy is dated the last day of February (28 or 29)

#### Scenario: No matching previous-month day copies nothing
- **Given** the current month is March and the previous month February has 28 days
- **When** the run on March 30 executes
- **Then** no copy is generated (February has no 30th)

#### Scenario: Unmarking stops future copies
- **Given** a transaction that was recurrent is later patched to `isRecurrent: false`
- **When** the next run on its recurrence day executes
- **Then** no copy is generated from it

### Requirement: Idempotent, non-duplicating generation
Generation MUST be idempotent: re-running a day's job — due to a retry, a
duplicate fire, or a worker replay — MUST NOT create duplicate copies. Each
source transaction MUST map to at most one copy per target month, enforced
deterministically (a stable dedup key), and MUST be scoped to the owning tenant.

#### Scenario: Re-run creates no duplicates
- **Given** the June 5 run already generated a user's due recurrent copies
- **When** the June 5 run executes again (retry or duplicate fire)
- **Then** no additional rows are created and the existing copies are unchanged

#### Scenario: Generation is tenant-scoped
- **Given** two tenants each have recurrent transactions in the previous month
- **When** the monthly run executes
- **Then** each tenant's copies are created only from that tenant's own transactions

### Requirement: Scales to large tenant and row counts
The generation MUST process tenants and their recurrent rows in **pages** rather
than loading everything into a single unit of work, and the orchestrating
workflow MUST bound its own execution history (e.g. via continue-as-new) so the
job completes for arbitrarily many tenants and rows without exhausting workflow
history or memory.

#### Scenario: Millions of recurrent rows across many tenants
- **Given** the system has a very large number of tenants each with recurrent transactions
- **When** the monthly run executes
- **Then** all tenants' copies are generated through paginated processing without a single workflow accumulating unbounded history

