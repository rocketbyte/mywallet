# add-wallet-sharing

## Why
Users want to share their financial picture with family members (or others)
without giving up control and without the member losing their own data. Today
"adding a member" *repoints* the member's `User.tenantId` at the owner's
tenant — the member's own wallet becomes orphaned and they can no longer see
their own finances. The product need is: every user keeps their own wallet,
can be invited into other wallets as a read-only **member**, and can switch
between wallets in the client. Owners additionally control whether members
see budget *values* (they always see balances, amounts, and progress bars).

## What changes
- `tenancy`: MODIFIED — membership becomes a first-class `TenantMembership`
  record decoupled from `User.tenantId` (which now always points at the
  user's own wallet). Adding a member no longer moves them; removing one
  no longer destroys their home wallet. New acting-wallet request context
  via the `X-Wallet-Id` header: requests are scoped to any wallet the caller
  owns or is a member of, and member context is **read-only** (all mutating
  verbs rejected). New `GET /api/me/wallets` lists every wallet the caller
  can act in. Roles reduce to `{ owner, member }`.
- `budgets`: ADDED — per-wallet `showBudgetToMembers` setting (default
  `true`, editable by the owner via `PATCH /api/tenants/me`). When `false`
  and the caller is acting as a member, budget responses mask configured
  budget amounts (`totalBudget`, `categories[].budgetAmount`) while still
  exposing spent amounts and server-computed progress percentages so
  clients can render progress bars without revealing the budget value.
- `transactions-api`: MODIFIED — `GET /api/transactions/spending-pace`
  masks `variableBudget` and `expectedDailyAverage` in member context when
  the wallet hides budget values; `status` (the pace colour) remains.

## Impacted capabilities
- `tenancy` (MODIFIED)
- `budgets` (ADDED requirement)
- `transactions-api` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-wallet-sharing/` (consumer:
wallet switcher UI, read-only mode, members & sharing section on the Plan
tab). See `openspec.link.json` and `design.md`.

## Out of scope
- Email invitation flow with explicit accept (future change — invites are
  auto-accepted for now; the membership model carries a `status` field so
  `pending` can be added without schema change).
- Write roles other than owner (no admin/editor tiers).
- Sharing a subset of data (per-category or per-period visibility).
- Chat assistant access for members (mutating chat calls are blocked by the
  read-only rule; no member-specific chat behaviour is added).
