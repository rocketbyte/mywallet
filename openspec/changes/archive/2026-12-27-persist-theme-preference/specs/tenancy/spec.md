# Tenancy — Delta

## ADDED Requirements

### Requirement: User theme preference persistence
The system MUST store an optional theme preference on the user record, scoped to
the account (per user, not per wallet/tenant). The only accepted values are
`light` and `dark`. `PATCH /api/me` MUST accept a `theme` field and MUST reject
any value outside the accepted set with a 400 and no partial write. `GET /api/me`
MUST return the stored `theme` when set and omit it when unset. An unset
preference MUST be interpreted by clients as `light`.

#### Scenario: User enables dark mode
- **Given** an authenticated user with no stored theme preference
- **When** they call `PATCH /api/me` with `{ "theme": "dark" }`
- **Then** the response is 200 with the updated user record containing `theme: "dark"`
- **And** a subsequent `GET /api/me` returns `theme: "dark"`

#### Scenario: User switches back to light
- **Given** an authenticated user whose stored theme is `dark`
- **When** they call `PATCH /api/me` with `{ "theme": "light" }`
- **Then** the stored preference becomes `light` and is returned on `GET /api/me`

#### Scenario: Invalid theme value is rejected
- **Given** an authenticated user
- **When** they call `PATCH /api/me` with `{ "theme": "solarized" }`
- **Then** the response is 400 and the stored preference is unchanged

#### Scenario: Unset preference defaults to light
- **Given** a user document that has no `theme` value
- **When** the client calls `GET /api/me`
- **Then** the response contains no `theme` field and the client renders light mode
