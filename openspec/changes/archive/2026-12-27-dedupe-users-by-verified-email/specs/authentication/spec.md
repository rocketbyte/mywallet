# Authentication — Delta

## MODIFIED Requirements

### Requirement: Just-in-time user and tenant provisioning
The first time a verified `authUid` is seen, the system MUST atomically create:

1. A `User` row keyed by `authUid` with `email`, `displayName` (best-effort), and timestamps.
2. A `Tenant` row owned by that user (`primaryUserId = user.id`), default currency and timezone applied.
3. A `TenantMember` row binding the user to the tenant with role `owner`.

Before creating a new `User`, the resolver MUST resolve an existing user in
this order: (a) by the IdP `(provider, subject)` identity or legacy `authUid`;
(b) if none, AND the incoming token asserts `emailVerified === true`, by that
email. When an existing user is found by verified email, the system MUST link
the new `(provider, subject)` to that user's `identities[]` and return it — it
MUST NOT create a second `User` for the same person. A token whose email is
NOT verified MUST NOT be linked to an existing user by email (it MUST fall
through to creating its own user), so an unverified email cannot attach to an
account it does not own.

#### Scenario: First sight of a new user
- **Given** a verified token whose email matches no existing user
- **When** the auth middleware resolves the identity
- **Then** a new `User`, owned `Tenant`, and `owner` membership are created

#### Scenario: Second IdP identity for the same verified email links, not duplicates
- **Given** a user already exists for `ana@example.com`
- **And** a request arrives with a different `(provider, subject)` whose token has `emailVerified: true` and the same email
- **When** the resolver runs
- **Then** the new `(provider, subject)` is appended to the existing user's `identities[]`, the existing user is returned, and no second `User` or `Tenant` is created

#### Scenario: Returning user via a linked identity
- **Given** a user whose `identities[]` already contains `(firebase, UID-B)`
- **When** a request arrives authenticated as `UID-B`
- **Then** the resolver returns that same existing user (so any wallet memberships are visible)

#### Scenario: Unverified email does not attach to an existing account
- **Given** a user already exists for `victim@example.com`
- **And** a request arrives with a new subject whose token has the same email but `emailVerified: false`
- **When** the resolver runs
- **Then** the existing account is NOT linked; the request provisions its own separate user
