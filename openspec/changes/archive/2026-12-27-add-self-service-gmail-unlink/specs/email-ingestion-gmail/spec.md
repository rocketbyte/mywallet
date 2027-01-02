# Email Ingestion — Gmail — Delta

## MODIFIED Requirements

### Requirement: Sync status surface
The system MUST expose:

- `GET /api/gmail/status/me` — current caller's sync state: linked email, lastSyncAt, watchExpiration, isActive, lastError, errorCount
- `GET /api/gmail/status/:userId` — same, for admin observability
- `POST /api/gmail/link` — internal admin helper to (re)link an account
- `DELETE /api/gmail/unlink/me` — self-service: the authenticated caller disconnects their **own** account. The target user MUST be derived from the auth token (the real caller, never the shared-wallet data owner and never a path id), so a read-only member cannot disconnect the wallet owner's account. It signals `stopSync` to the caller's workflow and MUST mark the account inactive; a missing account responds `404`.

Unlink MUST be authoritative and idempotent: because the webhook handler only acts on `isActive: true` accounts, the endpoint MUST set `isActive: false` regardless of the workflow's state. If signaling `stopSync` fails because the workflow has already finished (a "workflow execution already completed" / NotFound error), that MUST be treated as success (the sync is already stopped) and the account still marked inactive. Other signal failures (e.g. Temporal unreachable, where a live workflow may still be reading) MUST surface as an error so the caller can retry rather than receive a false success.
- `DELETE /api/gmail/unlink/:userId` — admin-key gated; signals `stopSync` to the workflow and marks the account inactive

#### Scenario: User checks sync status after connect
- **Given** a user has just completed the OAuth flow
- **When** they call `GET /api/gmail/status/me`
- **Then** the body shows `{ isActive: true, email: ..., watchExpiration: <future date>, lastError: null }`

#### Scenario: User disconnects their own account
- **Given** an authenticated user with a linked, active Gmail account
- **When** they call `DELETE /api/gmail/unlink/me`
- **Then** the server resolves the user from the token, signals `stopSync` to that user's `gmailSubscriptionWorkflow`, marks the account inactive, and responds `200 { status: "unlinked" }`

#### Scenario: Member cannot disconnect the owner's account
- **Given** a read-only member acting inside a shared wallet whose owner has a linked Gmail
- **When** the member calls `DELETE /api/gmail/unlink/me`
- **Then** the target is the member's own user id (not the data owner), so the owner's account is untouched — responding `404` when the member has no linked account of their own

#### Scenario: Disconnect with no linked account
- **Given** an authenticated user with no linked Gmail account
- **When** they call `DELETE /api/gmail/unlink/me`
- **Then** the response is `404 account_not_found`

#### Scenario: Disconnect when the sync workflow already finished
- **Given** an authenticated user whose `GmailAccount` is still `isActive: true` but whose `gmailSubscriptionWorkflow` has already completed
- **When** they call `DELETE /api/gmail/unlink/me` and the `stopSync` signal fails with "workflow execution already completed"
- **Then** the error is treated as success, the account is marked `isActive: false`, and the response is `200 { status: "unlinked" }`
