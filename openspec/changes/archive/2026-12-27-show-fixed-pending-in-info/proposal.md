# show-fixed-pending-in-info

## Why
The Fixed stat shows the user's recurring fixed-cost total, but not the part of it
still **pending** this month (bills not yet charged). That pending amount is the
backend's `reservedForFixed`. Surfacing it in the Fixed stat's explanation —
matching the Daily-avg sheet's footer pattern — tells the user how much of their
committed costs is still due. It is meaningful with or without a budget, so the
backend must provide it unconditionally.

## What changes
- `transactions-api`: MODIFIED — `reservedForFixed` (fixed commitment not yet
  posted this month) MUST be computed regardless of whether a budget is set
  (`0` when nothing is pending), instead of only when a budget exists.
- `dashboard`: ADDED — the Fixed stat's explanation sheet MUST end with a dynamic
  footer stating the remaining fixed amount still to pay this month
  (`reservedForFixed`), with the amount emphasised; when nothing is pending it
  MUST say the month's fixed bills are all paid.

## Impacted capabilities
- `transactions-api` (MODIFIED)
- `dashboard` (ADDED)

## Cross-repo
Paired with `mintly-app/openspec/changes/show-fixed-pending-in-info/` (consumer).
See `openspec.link.json`.

## Out of scope
- Changing how the Fixed total itself is computed.
- A per-bill breakdown of what's pending.
