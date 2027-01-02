# Design — add-wallet-sharing

## Context
All data controllers already scope queries through `getDataOwnerId(req)`,
which reads `req.user.dataOwnerId` (set by `MongoTenantProvisioner` to the
tenant's `primaryUserId`). That seam lets us introduce wallet switching
without touching any data query: a middleware repoints `dataOwnerId` for
the request after validating membership.

## Decisions

### 1. `TenantMembership` collection (not `Tenant.members[]`, not `User.tenantId`)
New model in `temporal-workflows/src/models` (shared with workers):

```
TenantMembership {
  tenantId:  ObjectId  // wallet being shared
  userId:    ObjectId  // the invited user
  role:      'member'           // owner is implicit via Tenant.primaryUserId
  status:    'active'           // future: 'pending' for email-accept flow
  invitedBy: ObjectId
  createdAt / updatedAt
}
unique index (tenantId, userId)
```

Why: `User.tenantId` must stay pointed at the user's *own* wallet so their
data and provisioning are untouched by sharing. An array on `Tenant` would
make the "wallets I can access" reverse lookup awkward; a join collection
indexes cleanly both ways.

Legacy note: `TenantService.addMember/removeMember` previously repointed /
unset `User.tenantId`. Those semantics are replaced; any user whose
`tenantId` currently points at someone else's tenant is re-homed by the
provisioner on next login (it already recreates a missing own-tenant).

### 2. Acting-wallet context: `X-Wallet-Id` header
- Absent, or equal to the caller's own `tenantId` → owner context (today's
  behaviour, zero overhead).
- Otherwise the middleware loads the tenant + an `active` membership row.
  No membership → **404** (invisible, consistent with the tenancy spec's
  cross-tenant rule). Found → the request proceeds with a **cloned**
  `req.user` whose `tenantId`/`dataOwnerId` point at the acting wallet and
  `walletRole = 'member'`.
- The clone matters: `MongoUserResolver` caches the `AuthUser` object for
  5 min; mutating it would leak member context into unrelated requests.

### 3. Read-only enforcement, one rule
In member context every request with a mutating verb (POST/PUT/PATCH/DELETE)
is rejected `403 { error: 'READ_ONLY_MEMBER' }` by the same middleware,
before any controller runs. No per-route allowlists: a member can do in
someone else's wallet exactly what GET can express. Own-wallet actions
(inviting, editing budgets, tenant settings) are performed without the
header / with their own wallet id, so they hit owner context.

Webhook/infra routes (`/gmail`, `/health`, `/auth`, docs) never carry the
header, so they are untouched.

### 4. Budget value masking
`Tenant.showBudgetToMembers: boolean` (default `true`), owner-editable via
the existing `PATCH /api/tenants/me`. Masking applies only when
`walletRole === 'member'` **and** the flag is `false`:

- Budget DTOs: `totalBudget: null`, `categories[].budgetAmount: null`,
  plus `budgetHidden: true` and server-computed `progressPercent` (total
  and per category) so progress bars render without the value. Spent
  amounts stay — they are the member's permitted "balances and amounts".
- Spending-pace DTO: `variableBudget: null`, `expectedDailyAverage: null`;
  `status` stays so pace colouring still works.
- `GET /api/tenants/me` in member context: `budgetLimit: null`.

Masking is applied at the controller/DTO layer (one shared helper), never
in the services — analyses and workers keep full numbers internally.

### 5. `GET /api/me/wallets`
Returns owner wallet first, then memberships:
`[{ id, name, ownerName, role: 'owner'|'member', budgetHidden }]`.
`budgetHidden` reflects `!showBudgetToMembers` so the client knows before
fetching budgets. (`budgetHidden` is always `false` for the owner row.)

### 6. Invite = auto-accept (for now)
`POST /api/tenants/me/members { email }` looks up an existing user by email
and creates an `active` membership immediately. Unknown email → 404 (client
shows "they need to sign up first"). The email-accept flow later only adds
`status: 'pending'` + an accept endpoint — no schema or API reshaping.

## Risks
- **Stale member context client-side** (member removed mid-session): every
  data request re-validates membership, so the next request 404s; the
  client falls back to the own wallet on `WALLET_NOT_FOUND`.
- **Masking bypass via other endpoints**: alerts/analyses text may quote
  budget numbers generated for the owner. Mitigated: alerts/analyses are
  generated per-wallet for the owner and are readable by members by design
  (they see the same data as the owner); the show/hide option covers the
  *configured budget values* in budget/pace/tenant DTOs, per requirements.
