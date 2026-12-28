# Design — harden-api-security

## Webhook OIDC verification
Google Pub/Sub push subscriptions attach an OIDC JWT in the `Authorization: Bearer`
header, signed by Google, with the audience configured on the subscription. We
verify it with `google-auth-library`'s `OAuth2Client.verifyIdToken` (already a
transitive dep at v9, pulled in by `googleapis`):

- `audience` = `PUBSUB_VERIFICATION_AUDIENCE` (the push endpoint URL or a custom aud).
- When `PUBSUB_SERVICE_ACCOUNT_EMAIL` is set, additionally assert
  `payload.email === that` and `payload.email_verified`.
- Implemented as `requirePubSubOIDC` middleware on the webhook route.
- Gated by config (opt-in): if no audience is configured, verification is skipped in
  any environment, so dev and not-yet-configured deployments keep working. In
  production the config loader logs a loud warning when the audience is missing
  (it does not fail-fast — making verification mandatory in production is deferred
  to follow-up `enforce-pubsub-webhook-oidc`).

Rejected on failure with 401 *before* the controller runs, so a spoofed body never
reaches `signalWithStart`.

## Admin-route gate
A full RBAC model (the `tenancy` spec's `owner`/`admin`/`member`) does not exist in
the data model yet, so building it is out of scope. Interim: an `requireAdminKey`
middleware compares an `x-admin-key` header against `ADMIN_API_KEY` with
`crypto.timingSafeEqual`. If `ADMIN_API_KEY` is unset the middleware denies (403) —
fail closed. Mounted on `/status/:userId`, `/link`, `/unlink/:userId`. `/status/me`
is untouched (normal user auth). When the RBAC model lands, this gate is replaced by
a role check (follow-up).

## CORS
Replace bare `cors()` with an origin allowlist from `CORS_ALLOWED_ORIGINS`
(comma-separated). The `origin` callback allows requests with no `Origin` (server-to-
server, curl) and echoes only allowlisted origins. Empty allowlist + production =
deny; empty allowlist + dev = allow all (developer convenience, logged).

## Body bounds
- `express.json({ limit: '256kb' })` — financial payloads are small; cap protects the
  JSON parser.
- The custom gunzip middleware gains a running byte counter; once the inflated size
  passes `MAX_DECOMPRESSED_BYTES` (default 1 MB) it destroys the stream and responds
  413. This closes the decompression-bomb hole.

## Secret-safe logging
A `redact(obj)` helper deep-clones request body/headers and replaces a denylist of
keys (`authorization`, `refreshToken`, `currentAccessToken`, `accessToken`, `code`,
`password`, `privateKey`, `token`, `idToken`) with `[REDACTED]`. The request-logging
middleware and the webhook's body log run through it.

## NoSQL operator rejection
A `scalarParam(value)` helper returns the value only when it is a string; objects/
arrays (operator-injection shapes) yield `undefined`. Applied where request query
values feed Mongo filters (`transactions` list `category`/`search`/date params, and
similar list endpoints). No new dependency — avoids `express-mongo-sanitize` in favor
of explicit coercion at the call sites that build queries.

## Error-envelope conformance
`errorHandler` already exists but leaks `err.message`. Bring it to the spec'd shape:
`{ error: 'InternalServerError', message: 'Something went wrong' }` + HTTP 500 in
production; in non-production it MAY include the real message to aid debugging. Stack
always logged server-side only. Honors `err.status`/`err.statusCode` when a handler
threw a typed HTTP error.

## Bypass-in-production conformance
`createAuthVerifier` throws when `config.firebase.authBypass && NODE_ENV ===
'production'`, satisfying the existing `authentication` spec requirement.

## New dependency
- `express-rate-limit` (small, no native deps) for the rate limiters.
