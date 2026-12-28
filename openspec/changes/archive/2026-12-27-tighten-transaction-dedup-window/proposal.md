# tighten-transaction-dedup-window

## Why
The pipeline's recent-duplicate guard (`storeTransaction` →
`findRecentDuplicate`) suppresses a new transaction when an existing one shares
`userId + amount + currency + transactionType` within a **±48h** window. That
window is far too wide for what the rule is meant to catch:

- The rule exists to drop *the same purchase notified twice* — a bank's
  "authorization" email followed minutes later by a "posted" email, or one
  message delivered by both webhook and polling. Those arrivals are minutes
  apart, not days.
- At ±48h, two **genuinely different** charges of the same amount and direction
  (a $12.00 lunch today and a $12.00 lunch tomorrow at the same kind of place)
  collapse into one. The second, real transaction is silently dropped,
  understating spend and corrupting budgets.

Narrowing the window to **±30 minutes** keeps the re-notification case covered
while making same-amount false positives vanishingly unlikely.

## What changes
- `transaction-pipeline`: MODIFIED — the recent-duplicate window narrows from
  ±48h to **±30 minutes**, symmetric around the new transaction's date. The
  match key is unchanged: `amount`, `currency`, `transactionType`, scoped to the
  tenant. Merchant is intentionally NOT part of the key (a re-notification can
  carry slightly different merchant text, so matching on it would *miss* real
  duplicates).
- The constant changes from `DUPLICATE_LOOKBACK_HOURS = 48` (hours) to
  `DUPLICATE_LOOKBACK_MINUTES = 30` (minutes); the criteria field changes from
  `windowHours` to `windowMinutes`. Both the MongoDB and Prisma repositories
  compute the window from minutes.
- The `(userId, emailId)` idempotency check is unchanged.

## Impacted capabilities
- `transaction-pipeline` (MODIFIED)

## Cross-repo
Backend-only. The duplicate decision lives entirely in the mywallet email
pipeline; the consumer (`mintly-app`) renders whatever transactions exist and
needs no change. The link is recorded for traceability only — see
`openspec.link.json` (`mintly-app` role `consumer`, not impacted).

## Out of scope
- Adding merchant (or any new attribute) to the dedup key.
- De-duplicating **manual** transaction entries — they do not flow through this
  pipeline and remain exempt per `add-manual-transaction-entry`.
- Surfacing a "duplicate skipped" count or audit trail in the API or UI.
