# Authentication — Delta

## MODIFIED Requirements

### Requirement: User language preference
The `User` record MUST support an optional `language` preference constrained to
the supported UI languages (`en`, `es`). The value is per-account and absent
until the user chooses one.

`GET /me` MUST include `language` in the response when it is set and MUST omit
it when unset. A `PATCH /me` endpoint MUST allow the authenticated user to set
their `language`. The endpoint MUST validate the value against the supported
set and MUST reject any unsupported value, or a request that provides no
updatable field, with `400`. On success it MUST persist the value and return
the full updated user (identical shape to `GET /me`). The preference MUST be
scoped to the authenticated user and never affect any other account.

#### Scenario: Setting a supported language
- **Given** an authenticated user
- **When** they `PATCH /me` with `{ "language": "es" }`
- **Then** the value is stored on their `User` record and the response (and a
  subsequent `GET /me`) reports `language: "es"`

#### Scenario: Rejecting an unsupported language
- **Given** an authenticated user with `language` already set to `en`
- **When** they `PATCH /me` with `{ "language": "fr" }`
- **Then** the request is rejected with `400` and the stored value remains `en`

#### Scenario: `/me` omits language when never chosen
- **Given** a user who has never set a language
- **When** they call `GET /me`
- **Then** the response contains no `language` field
