# Tasks — add-wallet-sharing (backend)

## Models (temporal-workflows)
- [x] `TenantMembership` model: tenantId, userId, role `'member'`, status `'active'`, invitedBy, timestamps; unique `(tenantId, userId)` index; export from models barrel.
- [x] `Tenant` model: add `showBudgetToMembers: { type: Boolean, default: true }`.
- [x] Rebuild temporal-workflows so backend-apis sees the new exports.

## Auth / wallet context
- [x] `walletContext` middleware: parse `X-Wallet-Id`; own/absent → owner context; otherwise validate active membership (404 if none), **clone** `req.user` with acting `tenantId`/`dataOwnerId`, `req.walletRole = 'member'` + `req.walletBudgetHidden`; reject mutating verbs in member context with 403 `READ_ONLY_MEMBER`.
- [x] Mounted once at the `/api` level right after `requireAuth` (covers every data route).
- [x] `getWalletRole(req)` / `isMemberContext(req)` / `isBudgetHidden(req)` helpers exported from the auth barrel.

## Tenant service / membership
- [x] `addMember`: create `TenantMembership` (idempotent upsert); stop repointing `User.tenantId`; reject owner's own email.
- [x] `removeMember`: delete membership row only; stop unsetting `User.tenantId`.
- [x] `listMembers`: owner (from `primaryUserId`) + active memberships joined to users, with role + joinedAt.
- [x] `update` (PATCH /tenants/me): accept `showBudgetToMembers`.
- [x] `getTenant` controller: member context reads the acting tenant (`getByTenantId`); masks `budgetLimit` when hidden.

## Wallets listing
- [x] `GET /api/me/wallets`: own wallet + active memberships → `{ id, name, ownerName, role, budgetHidden }` (OpenAPI documented).

## Budget masking
- [x] Shared `maskBudgetForMember(dto)` helper: null `totalBudget` / `limitAmount` / `balance` / `categories[].budget`, set `budgetHidden`, compute `progressPercent` (overall + per category).
- [x] Applied in `GET /budgets/current` when member context + wallet hides budgets.
- [x] Spending-pace controller: null `variableBudget`, `expectedDailyAverage`, `variancePct`, `safeToSpendRemaining`, `safeToSpendPerDay` under the same condition (all budget-derivable).

## Tests
- [x] Membership service: add keeps `User.tenantId`; remove leaves member's wallet intact; idempotent re-add; owner not addable; wallets listing order + budgetHidden.
- [x] walletContext middleware: no header → owner; member header → scoped + cached AuthUser not mutated; mutations 403; non-member/malformed id → 404; isBudgetHidden plumbed.
- [x] Masking: nulls + progressPercent (incl. zero-budget guard); spent kept.
- [x] Existing suites still green (45/45).

## Cross-repo handoff
- [ ] Backend deployed before mintly-app change is archived.
- [ ] Archive both change folders together.
