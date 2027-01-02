# Design — add-monthly-recurring-transaction-copy

## Problem
Every day, for every tenant, copy each transaction marked `isRecurrent` in the
previous month **whose day-of-month is due today** into the current month — so a
charge reappears on its own recurrence day, not bunched on the 1st. Must be
correct under retries/duplicate fires (no duplicates, no misses), handle
month-length differences, and scale to millions of rows.

## Day matching (the daily rule)
On run day `D` of a target month whose last day is `L`, with previous month
length `P`, the source slice of the **previous** month is:

- `D < L`  → previous month's day `D` only.
- `D === L` → previous month's days `D … end` (later days 29/30/31 that don't
  exist this month collapse onto the last day).
- `D > P`   → nothing (the previous month has no such day, e.g. the 30th when the
  previous month is February).

This is computed by the pure helper `recurringSourceWindow(today)`, which returns
the `[sourceStart, sourceEnd)` date-range (or `null`). The activities are
unchanged — they just receive this narrower window instead of the whole month.
The copy's own date is `targetDateInMonth(source, targetY, targetM0)`, which
clamps the day into the current month (Jan 29 → Feb 28).

## Topology

```
Temporal Schedule (cron "0 0 * * *", tz)         ── one global DAILY schedule, not per-tenant
   └─ startWorkflow: monthlyRecurringTransactionsWorkflow   (parent / dispatcher)
        resolve today's source-day window; null ⇒ no-op for the day
        loop pages of userIds with a recurrent row in that window:
          for each userId in page:
            startChild userMonthlyRecurringWorkflow(userId, window, targetMonth)
                       parentClosePolicy = ABANDON          ── fire-and-forget
                       workflowId = recurring-user-<id>-<YYYY-MM>-<DD>  ── per-day
          continueAsNew(nextCursor)                          ── bound parent history
        └─ child: userMonthlyRecurringWorkflow
             loop pages of that user's matched recurrent rows:
               copyRecurringTransactionsForUserPage(...)      ── idempotent activity
```

### Why one global schedule (not per-tenant)
Per-tenant schedules (like the daily analysis pair) would mean millions of
Schedule objects to store and fire. A single global schedule + a dispatcher
workflow that pages over tenants is the standard Temporal pattern for "do X for
every entity on a cadence." One schedule, O(users) work fanned across the worker
fleet.

### Why parent + child (fan-out) with ABANDON
- The parent is a **dispatcher**: it only lists users and starts children, then
  `continueAsNew`s with the next cursor so its event history stays small
  regardless of tenant count (the same continue-as-new discipline the Gmail watch
  workflow already uses).
- Children are started **fire-and-forget** (`parentClosePolicy: ABANDON`,
  awaiting only the *start*, not completion) so the parent never accumulates
  history proportional to the number of users. Each child is independently
  retried/durable.
- One child **per user** gives a natural failure/retry boundary and isolates a
  poisoned tenant from the rest.

### Pagination
- **Users:** `listUsersWithRecurringTransactions({ sourceStart, sourceEnd, cursor, limit })`
  returns a page of distinct `userId`s (cursor = last userId) that have ≥1
  recurrent row in the source month. Cursor pagination (not skip/limit) so it is
  stable and O(1) per page.
- **Per-user rows:** `copyRecurringTransactionsForUserPage({ userId, ..., afterId, limit })`
  pages the user's recurrent source rows by `_id > afterId` and returns the next
  cursor. A single user is not expected to have millions of rows, but the child
  loops pages and can `continueAsNew` if a page count threshold is crossed.

### Idempotency (the crux)
Each copy gets a **deterministic dedup key** so re-runs and duplicate schedule
fires can never create a second copy:

```
emailId = `recurring:${sourceTransactionId}:${targetYYYYMM}`
```

This reuses the existing unique sparse index `{ userId, emailId }`. The copy is
written with an **upsert** keyed on `{ userId, emailId }` using `$setOnInsert`, so:
- first run inserts the copy,
- any later run (retry, duplicate fire, replay) matches the existing doc and
  changes nothing.

Because each recurrent row in month M maps to exactly one copy in M+1 (its key
includes the immediate source id and the target month), the series advances one
month per run with no exponential growth: M's row → one M+1 copy → one M+2 copy …

### Copy semantics
- All attributes are copied verbatim (amount, merchant, category, subcategory,
  transactionType, note, currency, `isFixedExpense`).
- `isRecurrent` stays `true` on the copy so the series perpetuates.
- `transactionDate` moves to the **same day-of-month in the target month**,
  clamped to the target month's last day (e.g. Jan 31 → Feb 28/29).
- `source` is set to `recurring` (a new source value) to mark generated rows;
  provenance also lives in the `recurring:...` dedup key.

### Scaling / worker
The copy activities are pure MongoDB writes (no AI), so unlike the pipeline queue
(concurrency 1, to protect the local LLM) they are safe to parallelize. They run
on a **dedicated task queue** `recurring-queue` served by a dedicated worker with
a high `maxConcurrentActivityTaskExecutions`. Crucially, the daily rule spreads
the load: each day only the tenants whose recurrence day-of-month is today are
processed, so the work is ~1/30th of a month-end burst and naturally smoothed.

### Retries
- Activities use a MongoDB-style retry policy (exponential backoff, finite
  attempts). Because writes are idempotent upserts, retries are always safe.
- The Schedule uses overlap policy **SKIP** so a slow run is never doubled up.
- The per-day child workflow id (`…-<YYYY-MM>-<DD>`) makes duplicate fires of the
  *same day* idempotent while letting *different days* of the same tenant run.

## Known limitation: a >24h outage can skip a day
Each run resolves "today" from workflow time. If Temporal is up but a worker is
merely slow/restarting, the day's scheduled workflow still runs (late) the same
day and resolves the correct day. But if the system is down for a **full day**,
that day-of-month's copies are skipped (the next day matches the next
day-of-month, not the missed one). A future hardening option is a self-healing
sweep that, each day, copies any previous-month recurrent rows with
day-of-month ≤ today that have no copy yet — correct under outages, at the cost of
re-scanning each tenant's small recurrent set daily. v1 favors the cheaper
exact-day match; the idempotent dedup key makes adding the sweep later safe.

## Alternatives considered
- **Per-tenant schedules:** rejected — does not scale to millions of schedules.
- **Single workflow copies everything (no children):** rejected — unbounded
  history and one failure stalls all tenants.
- **A `recurrenceId` series field:** not needed for v1 — the immediate-source +
  target-month key is sufficient for idempotency, and "unmark to stop" already
  falls out of querying only rows still flagged `isRecurrent`.

## Schedule registration (no duplicate crons)
There is exactly **one** global schedule, identified by a fixed
`RECURRING_CONFIG.SCHEDULE_ID`. Both registration paths **upsert** that id
(update-if-present, else create), so re-running can never create a second cron:
- **Manual:** `scripts/seed-recurring-schedule.ts` (`npm run seed:recurring`).
- **Automatic:** a Helm `post-install,post-upgrade` hook Job runs
  `ensure-recurring-schedule` (backend image, in-cluster) on every deploy, so the
  schedule is always present and in sync without a manual step. The hook uses
  `hook-delete-policy: before-hook-creation,hook-succeeded` so hook Jobs don't
  pile up either. The job fails loudly (non-zero) on a genuine Temporal error.

## Data model touchpoints
- `Transaction.isRecurrent: boolean` (default false), index
  `{ isRecurrent, transactionDate, userId }` for the cross-tenant source scan.
- `source` enum gains `recurring`.
- Existing `{ userId, emailId }` unique sparse index is reused as the idempotency
  guard (no new index needed for dedup).
