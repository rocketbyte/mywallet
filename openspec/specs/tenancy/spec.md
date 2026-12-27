# Tenancy

## Purpose
Provide strict multi-tenant isolation. Every user belongs to one or more tenants; every data row is scoped by `userId` (the tenant owner). The REST surface lets owners manage tenant metadata and membership.

## Requirements

### Requirement: Every data row carries a tenant scope
Every persisted entity that holds tenant-owned data (`Email`, `Transaction`, `Budget`, `Alert`, `GmailAccount`, `ScheduleConfig`) MUST carry a `userId` field. Queries MUST filter by `userId`. Cross-tenant reads MUST be impossible through the API surface.

#### Scenario: Tenant A cannot read Tenant B's transactions
- **Given** Tenant A and Tenant B both have stored transactions
- **When** an authenticated user from Tenant A calls `GET /api/transactions`
- **Then** the response contains only Tenant A's transactions, never any from Tenant B

#### Scenario: Direct id access across tenants
- **Given** Tenant A's user knows the `id` of a Tenant B transaction
- **When** Tenant A's user calls `GET /api/transactions/<that-id>`
- **Then** the response is HTTP 404 (not 200, not 403 — the row is invisible)

### Requirement: Tenant profile endpoint
`GET /api/tenants/me` MUST return the active tenant document (id, name, currency, timezone, members count, ownership, createdAt). `PATCH /api/tenants/me` MUST accept partial updates to mutable fields (name, currency, timezone) restricted to roles `owner` or `admin`.

#### Scenario: Member tries to rename the tenant
- **Given** an authenticated user with role `member`
- **When** they call `PATCH /api/tenants/me` with `{ "name": "New" }`
- **Then** the response is HTTP 403

### Requirement: Member management
The system MUST expose:

- `GET /api/tenants/me/members` — list of `{ userId, email, role, joinedAt }`
- `POST /api/tenants/me/members` — add an existing user to the tenant with a role (`admin` or `member`); restricted to `owner`/`admin`
- `DELETE /api/tenants/me/members/:userId` — remove a member; restricted to `owner`/`admin`; the primary owner MUST NOT be removable

#### Scenario: Removing the primary owner
- **Given** a tenant with one owner and two members
- **When** an admin calls `DELETE /api/tenants/me/members/<ownerUserId>`
- **Then** the response is HTTP 400 and the membership is unchanged

### Requirement: Role enumeration
A `TenantMember` MUST have exactly one role from the set `{ owner, admin, member, guest }`. Only one `owner` per tenant. Roles MUST be enforced at the controller layer.

#### Scenario: Promote member to admin
- **Given** a tenant owner
- **When** they post `{ "userId": ..., "role": "admin" }`
- **Then** the member row's role is updated to `admin` and persisted

### Requirement: `/api/me` returns tenant context
`GET /api/me` MUST return the caller's user profile **and** their active tenant summary (id, name, role within that tenant). Clients use this to render role-gated UI.

#### Scenario: Member calls /me
- **Given** an authenticated user with role `member` in tenant X
- **When** they call `GET /api/me`
- **Then** the body includes `{ user: {...}, tenant: { id: "X", role: "member", ... } }`
