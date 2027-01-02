# add-category-budget-alerts

## Why
Alerts are described in the `alerts` and `budgets` specs and rendered end-to-end by
the frontend (bell-icon unread badge, unread highlight, tap-to-read), but **no alert
is ever generated** — the feed is always empty. The single most valuable alert is the
one the specs already promise: when a category's spending crosses the budget the user
set for it. The signal is available at exactly the right moment — an email arrives, the
pipeline classifies, extracts, and categorizes it, and immediately after the transaction
is persisted we can compare that category's month-to-date spend against its budget limit.
This change makes the backend generate a persistent, deduplicated `over` alert at store
time so the already-built notification surface finally has something to show.

## What changes
- `alerts` (MODIFIED): pin down over-budget generation as a concrete, store-time,
  per-category behavior that fires **exactly once** per `(tenant, category, year, month)`.
  Extend the alert envelope with `readAt` (persisted when marked read) and an internal
  `dedupeKey` that makes generation idempotent under Temporal retries and email replays.
  Align the envelope's read field to the one the API and frontend already use (`read`,
  not `isRead`).
- `budgets` (MODIFIED): specify the store-time threshold evaluation precisely. Because a
  budget's `spentAmount` is computed live on read (never persisted), evaluation aggregates
  the category's month-to-date debit total for the transaction's month, resolves the
  effective (carry-forward-aware) category limit, and asks the alerts capability to create
  the alert when the total meets or exceeds that limit.

## Impacted capabilities
- `alerts` (MODIFIED)
- `budgets` (MODIFIED)

## Out of scope
- **Frontend work.** The alerts feed, bell-icon unread badge, unread highlight, and
  tap-to-mark-read are already implemented in `mintly-app` and require no change. This is
  a backend-only change; once the backend emits alerts the existing UI surfaces them.
- **Push / email notifications.** Alerts are persisted and surfaced in-app via the badge
  only. Delivering them through a push channel is a separate, later change.
- **The 80% "approaching" warning.** The existing spec mentions an 80% threshold; this
  change makes the 100% (over-limit) alert a MUST and leaves the 80% warning as an optional
  MAY, to be productized separately.
- **Large-charge / low-balance / tip alerts.** Other `kind`s stay as specified and
  unimplemented; only `over` is delivered here.
- **Back-generating alerts for months already over budget** before this ships. Generation
  is going-forward, triggered by newly stored transactions.

## Cross-repo
None. Backend-only (`--no-pair`). The frontend `alerts-feed` spec already covers display,
badge, and read-state behavior; no sibling change is required.
