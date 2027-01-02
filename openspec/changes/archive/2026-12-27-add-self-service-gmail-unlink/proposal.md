# Self-service Gmail unlink endpoint

## Why

The only way to unlink a Gmail account today is `DELETE /api/gmail/unlink/:userId`,
which is **admin-key gated** and takes a path id. A normal authenticated user has
no way to disconnect their *own* account and stop the sync workflow from reading
their email. The client (Mintly) needs a safe, self-service endpoint to power a
"Disconnect" button.

A path-id endpoint is also the wrong shape for self-service: in a shared-wallet
context the effective *data owner* differs from the caller, so deriving the
target from anything but the authenticated identity risks a read-only member
disconnecting the owner's account.

## What changes

- Add `DELETE /api/gmail/unlink/me`: authenticated (no admin key), deriving the
  target user from the bearer token via `getUserId` (the real caller — **not**
  `getDataOwnerId`). It reuses the existing provider `unlinkAccount`, which
  signals `stopSync` to the user's `gmailSubscriptionWorkflow` and marks the
  account inactive.
- Returns `200 { status: "unlinked" }` on success, `404` when the caller has no
  linked account (the client treats that as already-disconnected).
- The admin `DELETE /api/gmail/unlink/:userId` is unchanged; the `/me` route is
  registered before it so the literal `me` is not captured by the param route.

## Impact

- Affected specs: `email-ingestion-gmail` ("Sync status surface" gains the `/me`
  unlink endpoint).
- Affected code: `gmail-webhook.controller.ts` (`unlinkMe`),
  `gmail-webhook.routes.ts` (new route).
- Cross-repo: produces the endpoint consumed by mintly-app change
  `add-gmail-disconnect-button`.
