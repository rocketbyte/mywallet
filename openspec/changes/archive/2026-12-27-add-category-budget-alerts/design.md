# Design — add-category-budget-alerts

## Context

Two facts about the current implementation shape every decision here:

1. **Budget spend is never persisted.** `Budget.categories[].spentAmount` is always `0`
   in Mongo; the real figure is aggregated live from `Transaction` rows on every read
   (`budget.service.ts → getSpentByCategory`). There is no counter to "cross". Any
   store-time evaluation must aggregate the category's month-to-date debit total itself.

2. **Budgets carry forward.** The effective budget for a month is the exact row for that
   month, else the most recent row at or before it (`budget.service.ts → resolveEffective`).
   A category's limit for the transaction's month must be resolved through this same rule,
   not by a naive `findOne({ year, month })`.

The frontend is already complete: it reads `alert.read` to render the unread dot and
read-opacity, and `selectUnreadAlerts` drives the bell-icon badge (hidden at `0`). So the
entire task is: **make the backend create the right `over` alert, exactly once.**

## Where generation runs

Alert evaluation runs **inside the `storeTransaction` activity** (`pipeline.activities.ts`),
after the transaction for this email is resolved — not as a new pipeline step.

- The pipeline's "exactly three steps" contract (`transaction-pipeline`) stays intact; the
  store step already performs side effects (email status update, fixed-expense inheritance),
  and budget-alert evaluation is one more side effect of storing.
- Evaluation runs for both the genuine-insert return **and** the same-email idempotent
  return. That way, if the activity crashes after the transaction is written but before the
  alert is written, the Temporal retry — which now takes the idempotent path — still
  evaluates and creates the alert. Idempotency below makes this safe.
- Only `transactionType === 'debit'` transactions are evaluated. Credits never spend a
  budget.

## Idempotency: `dedupeKey` + partial unique index

Generation must be exactly-once per `(tenant, category, year, month)` despite Temporal
retries, email replays, and every subsequent same-category transaction in the month.

`Alert` gains an optional `dedupeKey: string` plus a partial unique index
`{ userId: 1, dedupeKey: 1 }` (unique where `dedupeKey` exists). Over-budget alerts use:

```
over:budget:<category>:<year>-<month>   e.g. "over:budget:Shopping:2026-7"
```

Creation is an upsert-if-absent keyed on `(userId, dedupeKey)`. Two concurrent stores race
into the unique index; one wins, the other's duplicate-key error is swallowed. Manual and
non-budget alerts leave `dedupeKey` unset and are never deduplicated. Category is used
verbatim as the pipeline stored it (default `'Other'`), so the key matches the same
category the budget limits by.

## Threshold rule

Let `mtd` = sum of `amount` for `{ userId, category, transactionType: 'debit' }` with
`transactionDate` in the transaction's calendar month (this includes the just-stored row).
Let `limit` = the effective budget's `budgetAmount` for that category.

- If there is no effective budget, or the category is not budgeted, or `limit <= 0`:
  no alert.
- If `mtd >= limit`: create the `over` alert (idempotent). Reaching 100% counts as
  crossing, matching the existing spec's "80% or 100%" language for the 100% line.

The 80% "approaching" warning is intentionally not implemented; if added later it becomes a
second `dedupeKey` variant (`approaching:budget:...`) so the two thresholds dedupe
independently.

## Shared limit resolver

`resolveEffective` / category-limit lookup currently lives in `budget.service.ts`
(backend-apis). The store activity lives in `temporal-workflows`, which cannot import from
backend-apis. To avoid divergent carry-forward logic, the resolver moves to
`temporal-workflows/src/shared` (alongside `recent-duplicate.ts`, `normalize-merchant.ts`)
and both `budget.service.ts` and the activity import it. This keeps a single source of
truth for "what is the effective limit for category X in month M".

## Alert content

- `kind: 'over'`
- `title`: names the category, e.g. `"Shopping budget exceeded"`.
- `body`: shows spent vs. limit in the tenant currency, e.g.
  `"You've spent $530.00 of your $500.00 Shopping budget this month (106%)."`
- Copy is generated server-side; the frontend renders `title`/`body` verbatim. i18n of
  alert copy is out of scope (bodies are stored as generated, consistent with existing
  manual/chat alerts).

## `readAt`

The `Alert` model gains `readAt?: Date`. `markRead` sets `read: true` and `readAt: now`
only on the first transition (guard on `read: false` in the update filter) so re-marking
does not advance `readAt`, satisfying the existing idempotence requirement. `readAt` is
added to the DTO. The frontend does not need it, but it makes the "when did they see it"
data auditable and matches the long-standing spec text.

## Rejected alternatives

- **A 4th pipeline step / dedicated `evaluateBudgetAlerts` activity.** Cleaner separation,
  but tightens coupling to the strict "exactly three steps" pipeline contract and adds an
  orchestration hop for a cheap DB comparison. Folding it into the store step's existing
  side-effect phase is simpler and keeps the pipeline spec untouched.
- **Persisting `spentAmount` and alerting on a real counter crossing.** Would require
  reworking the whole budget aggregation model (currently read-time only) and risks drift
  between the counter and the live aggregate. Aggregating month-to-date at store time reuses
  the existing, authoritative source (transactions) and is O(one indexed group query).
