# Authentication

## Purpose
Establish caller identity and resolve it to an internal `User` + active `Tenant` for every protected request. Provider-neutral by design: Firebase is the current IDP, but the rest of the system MUST NOT depend on Firebase-specific identifiers.

## Requirements

### Requirement: Firebase ID token verification
The API MUST verify the `Authorization: Bearer <token>` header against the configured Firebase project using `firebase-admin` before any protected handler runs. The verified subject (`uid`) MUST be exposed to downstream code as `authUid`, not `firebaseUid`.

#### Scenario: Valid token
- **Given** a client sends a valid, non-expired Firebase ID token issued by the configured project
- **When** the auth middleware runs
- **Then** `req.user.authUid` is set, the internal `User` and active `Tenant` are loaded, and the next handler runs

#### Scenario: Token from wrong Firebase project
- **Given** a client sends a token issued by a different Firebase project
- **When** verification runs
- **Then** the response is HTTP 401 and no downstream code executes

### Requirement: Just-in-time user and tenant provisioning
The first time a verified `authUid` is seen, the system MUST atomically create:

1. A `User` row keyed by `authUid` with `email`, `displayName` (best-effort), and timestamps.
2. A `Tenant` row owned by that user (`primaryUserId = user.id`), default currency and timezone applied.
3. A `TenantMember` row binding the user to the tenant with role `owner`.

The provisioning MUST be safe against concurrent first-request races on the same `authUid` — duplicate-key errors MUST be handled by re-reading the existing row rather than surfaced to the client.

#### Scenario: First-ever request for a brand-new user
- **Given** an unseen `authUid` makes its first authenticated request
- **When** the auth middleware resolves the user
- **Then** a `User`, a `Tenant`, and a `TenantMember(owner)` are persisted before the handler runs

#### Scenario: Two parallel requests for the same new user
- **Given** two requests arrive simultaneously for an unseen `authUid`
- **When** both attempt to provision
- **Then** exactly one set of rows exists afterward, the other request transparently re-reads them, and both succeed with HTTP 200

### Requirement: Bypass verifier for local development
The system MUST support a non-production `bypass` auth mode selected by `AUTH_VERIFIER=bypass`. In bypass mode the verifier MUST accept a header-supplied test identity and MUST refuse to run when `NODE_ENV=production`.

#### Scenario: Bypass mode in production
- **Given** the process boots with `NODE_ENV=production` and `AUTH_VERIFIER=bypass`
- **When** the auth factory wires the verifier
- **Then** the process fails fast with an error rather than starting the API

### Requirement: Account status surfaced on auth failure
When verification fails for a known reason (disabled user, deleted user, revoked refresh), the 401 response body MUST distinguish the reason in `message` so the client can prompt re-authentication appropriately.

#### Scenario: Disabled Firebase user
- **Given** a request from a previously-active user whose Firebase account is now disabled
- **When** verification runs
- **Then** the 401 body indicates the account status so the client can show the right re-login UI

### Requirement: Re-mint on stale token
The API MUST return HTTP 401 (not 403) for any expired-token scenario so the client can call `getIdToken(true)` and retry the same request.
