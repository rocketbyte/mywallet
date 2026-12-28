# Tenancy — Delta

## ADDED Requirements

### Requirement: Acting-wallet request context
The API MUST accept an optional `X-Wallet-Id` header naming a tenant id.
When absent or equal to the caller's own tenant, the request MUST run in
owner context against the caller's own wallet (current behaviour). When it
names another tenant, the request MUST be scoped to that wallet's data
(`dataOwnerId` = that tenant's `primaryUserId`) only if the caller holds an
`active` membership in it; otherwise the response MUST be HTTP 404, making
non-shared wallets invisible. The acting context MUST be resolved per
request and MUST NOT leak into other requests by the same user.

#### Scenario: Member reads a shared wallet's transactions
- **Given** user B holds an active membership in tenant A
- **When** B calls `GET /api/transactions` with `X-Wallet-Id: <tenantA>`
- **Then** the response contains tenant A's transactions, identical to what A sees

#### Scenario: Non-member tries a wallet id
- **Given** user C has no membership in tenant A
- **When** C sends any request with `X-Wallet-Id: <tenantA>`
- **Then** the response is HTTP 404

#### Scenario: No header means own wallet
- **Given** any authenticated user
- **When** they call a data endpoint without `X-Wallet-Id`
- **Then** the request is scoped to their own wallet in owner context

### Requirement: Member context is read-only
Member context MUST be read-only: when the acting wallet differs from the
caller's own wallet, every request using a mutating HTTP verb (POST, PUT,
PATCH, DELETE) MUST be rejected with HTTP 403 and error code
`READ_ONLY_MEMBER` before reaching any handler. GET
requests MUST behave exactly as they do for the owner, except for budget
value masking defined in the `budgets` capability.

#### Scenario: Member tries to delete a transaction
- **Given** user B acting in tenant A's wallet
- **When** B calls `DELETE /api/transactions/<id>` with `X-Wallet-Id: <tenantA>`
- **Then** the response is HTTP 403 with `{ "error": "READ_ONLY_MEMBER" }` and the transaction is unchanged

#### Scenario: Member tries to update the budget
- **Given** user B acting in tenant A's wallet
- **When** B calls `POST /api/budgets` with `X-Wallet-Id: <tenantA>`
- **Then** the response is HTTP 403 with `{ "error": "READ_ONLY_MEMBER" }`

### Requirement: Wallets listing
`GET /api/me/wallets` MUST return every wallet the caller can act in: their
own wallet first (`role: "owner"`), then one entry per active membership
(`role: "member"`), each as `{ id, name, ownerName, role, budgetHidden }`.
`budgetHidden` MUST be `true` only on member entries whose wallet has
`showBudgetToMembers` disabled.

#### Scenario: User with one shared wallet
- **Given** user B owns their wallet and is a member of tenant A
- **When** B calls `GET /api/me/wallets`
- **Then** the body lists B's wallet with `role: "owner"` followed by tenant A's wallet with `role: "member"`

## MODIFIED Requirements

### Requirement: Member management
Membership MUST be stored as `TenantMembership` records
(`tenantId`, `userId`, `role`, `status`, `invitedBy`) decoupled from
`User.tenantId`, which MUST always reference the user's own wallet. The
system MUST expose, in owner context only:

- `GET /api/tenants/me/members` — owner plus active members as `{ id, email, displayName, role, joinedAt }`
- `POST /api/tenants/me/members` — body `{ email }`; adds an existing user as an `active` member immediately (auto-accept; an email-accept flow may later introduce `pending` status). Unknown email → 404. Re-adding an existing member is idempotent. Restricted to the wallet owner. The owner MUST NOT be addable as a member of their own wallet.
- `DELETE /api/tenants/me/members/:userId` — deletes the membership record only; the removed user's own wallet and data MUST be unaffected. Restricted to the wallet owner. The owner MUST NOT be removable.

Adding or removing a member MUST NOT modify the member's `User.tenantId`
or any of their data.

#### Scenario: Invited member keeps their own wallet
- **Given** user B with their own wallet and transactions
- **When** owner A adds B by email
- **Then** B can switch into A's wallet, and B's own wallet and data are unchanged

#### Scenario: Removing a member detaches only the share
- **Given** user B is an active member of tenant A
- **When** A calls `DELETE /api/tenants/me/members/<B>`
- **Then** B's membership row is deleted, B's next request with `X-Wallet-Id: <tenantA>` is HTTP 404, and B's own wallet is intact

#### Scenario: Inviting an email with no account
- **Given** no user exists with `new@example.com`
- **When** the owner posts `{ "email": "new@example.com" }`
- **Then** the response is HTTP 404 (the client may suggest signing up first)

### Requirement: Role enumeration
A wallet relationship MUST have exactly one role from `{ owner, member }`.
The owner is the tenant's `primaryUserId` (implicit, exactly one per
wallet); every `TenantMembership` row is a `member`. Members are read-only.
Role MUST be enforced by middleware before handlers run.

#### Scenario: Only owner manages members
- **Given** user B acting as a member of tenant A
- **When** B calls `POST /api/tenants/me/members` in their **own** wallet context
- **Then** the request succeeds for B's own wallet — member management always targets the caller's own wallet
