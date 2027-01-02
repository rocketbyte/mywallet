# Email Ingestion (Gmail) — Delta

## MODIFIED Requirements

### Requirement: Pub/Sub webhook intake
`POST /api/gmail/webhook` MUST accept Google Pub/Sub push notifications, MUST decode
the base64 payload, and MUST forward an `incomingWebhook` signal to the matching
`gmailSubscriptionWorkflow`. The endpoint stays outside user (Firebase) auth. When a
verification audience is configured (`PUBSUB_VERIFICATION_AUDIENCE`, and optionally
`PUBSUB_SERVICE_ACCOUNT_EMAIL`) the endpoint MUST verify the Google-signed OIDC token
on the push request — issuer `https://accounts.google.com`, matching audience, and
matching service-account email when set — before doing any work, and MUST reject a
request with a missing or invalid token with HTTP 401 without signalling any
workflow. When no audience is configured, verification is skipped (the endpoint is
unverified); the process SHOULD warn at boot under `NODE_ENV=production` that the
webhook is unverified. The endpoint MUST return HTTP 200 on successful processing
(and on ignorable/orphan notifications) so Pub/Sub does not retry.

> Note: making verification mandatory in production (fail-fast) is deferred to the
> follow-up change `enforce-pubsub-webhook-oidc`.

#### Scenario: Verified Pub/Sub notification
- **Given** verification is configured and Google delivers a notification carrying a valid OIDC token for a watched account
- **When** the webhook controller runs
- **Then** the workflow receives an `incomingWebhook` signal with `{ emailAddress, historyId, timestamp }` and the endpoint returns HTTP 200

#### Scenario: Spoofed notification without a valid token
- **Given** verification is configured and a request arrives with no OIDC token (or an invalid one)
- **When** the webhook controller runs
- **Then** the endpoint returns HTTP 401, no workflow is signalled, and nothing is processed

#### Scenario: Verification not configured
- **Given** `PUBSUB_VERIFICATION_AUDIENCE` is unset
- **When** a Pub/Sub notification arrives
- **Then** the endpoint processes it without OIDC verification (and the unverified state was warned at boot in production)

#### Scenario: Notification for an unknown account
- **Given** a verified payload references an `emailAddress` that has no matching `GmailAccount`
- **When** the webhook controller runs
- **Then** the endpoint logs the orphan and still returns HTTP 200

### Requirement: Sync status surface
The system MUST expose:

- `GET /api/gmail/status/me` — current caller's sync state: linked email, lastSyncAt, watchExpiration, isActive, lastError, errorCount. Available to any authenticated user, scoped to their own account.
- `GET /api/gmail/status/:userId` — same, for admin observability
- `POST /api/gmail/link` — internal admin helper to (re)link an account
- `DELETE /api/gmail/unlink/:userId` — signals `stopSync` to the workflow and marks the account inactive

The `:userId`, `link`, and `unlink` routes operate on accounts the caller does not
necessarily own and therefore MUST require an internal admin credential
(`x-admin-key`, compared in constant time against `ADMIN_API_KEY`) in addition to
passing the normal middleware. A request to these routes without a valid admin
credential MUST be rejected with HTTP 403 and MUST NOT read, link, or unlink the
account. The `:userId`, `link`, and `unlink` routes MUST be disabled (return 403)
when `ADMIN_API_KEY` is not configured, so they cannot be reached unprotected. The
`status/me` route MUST remain available to ordinary authenticated users without the
admin credential.

#### Scenario: User checks sync status after connect
- **Given** a user has just completed the OAuth flow
- **When** they call `GET /api/gmail/status/me`
- **Then** the body shows `{ isActive: true, email: ..., watchExpiration: <future date>, lastError: null }`

#### Scenario: Non-admin tries to read another user's status
- **Given** an authenticated user without the admin credential
- **When** they call `GET /api/gmail/status/<other-user-id>`
- **Then** the API responds with HTTP 403 and discloses nothing about the other account

#### Scenario: Admin credential not configured
- **Given** `ADMIN_API_KEY` is unset
- **When** any caller hits `DELETE /api/gmail/unlink/:userId`
- **Then** the API responds with HTTP 403 and performs no unlink
