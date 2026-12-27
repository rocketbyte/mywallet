# Email Ingestion — Gmail

## Purpose
Connect a tenant's Gmail account, keep an active push subscription via Google Pub/Sub, and reliably surface every new message to downstream processing without polling. The lifecycle is owned by one long-running Temporal workflow per linked account.

## Requirements

### Requirement: OAuth connect flow
The system MUST expose `POST /api/auth/connect` to issue a Gmail OAuth authorization URL. The OAuth `state` parameter MUST embed the caller's `userId` and email so the callback can re-associate the granted credentials with the correct tenant without trusting client-provided IDs.

#### Scenario: User starts a connect flow
- **Given** an authenticated user
- **When** they call `POST /api/auth/connect { "email": "u@example.com", "provider": "gmail" }`
- **Then** the response contains a `authUrl` redirecting to Google's consent screen with `state` containing the encoded `userId`

#### Scenario: Connect for a provider that isn't implemented yet
- **Given** a request with `{ "provider": "outlook" }`
- **When** the provider registry is consulted
- **Then** the response is HTTP 400 indicating the provider is not enabled

### Requirement: OAuth callback persists the refresh token
`GET /api/auth/gmail/callback` MUST exchange the authorization code, persist (or upsert) the resulting refresh token on `GmailAccount(userId)`, and start a `gmailSubscriptionWorkflow` with workflow id `gmail-sub-<userId>`. If a workflow already exists for that id, the existing one MUST be reused.

#### Scenario: Successful Gmail consent
- **Given** the user returns from Google with a valid `code`
- **When** the callback runs
- **Then** a `GmailAccount` row is upserted, a refresh token is stored, and a `gmailSubscriptionWorkflow` is signaled or started

#### Scenario: User re-authorizes after revocation
- **Given** an existing `GmailAccount` whose refresh token was revoked
- **When** the callback completes for the same `userId`
- **Then** the refresh token is replaced, and a `forceTokenRefresh` signal is sent to the running workflow so it picks up the new credentials immediately

### Requirement: Pub/Sub watch lifecycle
The system MUST register a Gmail `users.watch` subscription for each linked account, MUST renew it before its 7-day Google-enforced expiry (renewal buffer: configurable, default 24 hours), and MUST track the current `historyId` so incremental fetches are possible.

#### Scenario: Watch renewal
- **Given** a `gmailSubscriptionWorkflow` whose last successful renew was 6 days ago
- **When** the next iteration of the workflow loop runs
- **Then** `renewGmailWatch` is invoked and `lastWatchRenewedAt` and `watchExpiration` are updated

### Requirement: Proactive OAuth token refresh
The workflow MUST refresh the short-lived access token before it expires (default: refresh when fewer than 10 minutes remain) and MUST also support a `forceTokenRefresh` signal for explicit refreshes after re-auth.

#### Scenario: Token expiring soon
- **Given** the access token has < 10 minutes of life remaining
- **When** the workflow loop wakes
- **Then** `checkAndRefreshToken` runs and the in-workflow `currentAccessToken` is replaced

### Requirement: Permanent revocation detection
If the OAuth refresh attempt returns an `invalid_grant` (or other permanent revocation indicator), the workflow MUST mark `GmailAccount(userId)` inactive with the revocation reason, MUST exit cleanly, and MUST NOT keep retrying.

#### Scenario: Refresh token revoked by user
- **Given** the user revokes access from their Google account
- **When** the workflow next attempts a token refresh
- **Then** the activity throws `invalid_grant`, the workflow detects revocation, deactivates the account, and exits

### Requirement: Pub/Sub webhook intake
`POST /api/gmail/webhook` MUST accept Google Pub/Sub push notifications, MUST decode the base64 payload, and MUST forward an `incomingWebhook` signal to the matching `gmailSubscriptionWorkflow`. The endpoint MUST be unauthenticated (verification is via Google's signed request when configured) and MUST return HTTP 200 on success so Pub/Sub does not retry.

#### Scenario: Valid Pub/Sub notification
- **Given** Google delivers a notification for a watched account
- **When** the webhook controller runs
- **Then** the workflow receives an `incomingWebhook` signal with `{ emailAddress, historyId, timestamp }` and the endpoint returns HTTP 200

#### Scenario: Notification for an unknown account
- **Given** the payload references an `emailAddress` that has no matching `GmailAccount`
- **When** the webhook controller runs
- **Then** the endpoint logs the orphan and still returns HTTP 200

### Requirement: History API drives email fetch
On each webhook signal, the workflow MUST call Gmail's History API starting from the last processed `historyId`, MUST persist each new `Email`, and MUST trigger an `emailProcessingWorkflow` execution scoped to the newly-fetched message ids.

#### Scenario: Webhook delivers two new messages
- **Given** the last seen `historyId` is H0 and Gmail History reports messages M1, M2 since H0
- **When** the workflow processes the signal
- **Then** Emails M1, M2 are persisted, the new `historyId` is stored, and an `emailProcessingWorkflow` is started with `emailIds: [M1, M2]`

### Requirement: Sync status surface
The system MUST expose:

- `GET /api/gmail/status/me` — current caller's sync state: linked email, lastSyncAt, watchExpiration, isActive, lastError, errorCount
- `GET /api/gmail/status/:userId` — same, for admin observability
- `POST /api/gmail/link` — internal admin helper to (re)link an account
- `DELETE /api/gmail/unlink/:userId` — signals `stopSync` to the workflow and marks the account inactive

#### Scenario: User checks sync status after connect
- **Given** a user has just completed the OAuth flow
- **When** they call `GET /api/gmail/status/me`
- **Then** the body shows `{ isActive: true, email: ..., watchExpiration: <future date>, lastError: null }`

### Requirement: Workflow history bounded
The `gmailSubscriptionWorkflow` MUST call `continueAsNew` when either (a) the elapsed time exceeds the configured day threshold or (b) the Temporal event history length exceeds the configured ceiling, so a busy inbox cannot exhaust the workflow-task replay budget.
