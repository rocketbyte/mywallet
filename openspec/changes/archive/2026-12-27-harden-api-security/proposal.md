# harden-api-security

## Why
A security review against the OWASP Top 10 (2021) found the REST surface is not
production-safe for a multi-tenant **financial** API. The highest-impact gaps:

- **Unauthenticated, unverified Pub/Sub webhook** (A07). `POST /api/gmail/webhook`
  skips auth and never verifies Google's signed OIDC push token, so anyone can
  POST a spoofed `{emailAddress, historyId}` and drive another account's sync
  workflow.
- **Broken access control on the "admin" Gmail routes** (A01). `GET
  /api/gmail/status/:userId`, `POST /api/gmail/link`, and `DELETE
  /api/gmail/unlink/:userId` are documented as admin/observability helpers but
  have **no** authorization beyond ordinary user auth — any authenticated user can
  read, link, or unlink another user's account by passing their id.
- **Secrets and financial PII written to logs** (A09/A02). The global request
  logger records every body and query, including OAuth refresh tokens and all
  transaction data.
- **Permissive CORS** (A05) — `cors()` reflects any origin on a token-authed API.
- **Unbounded request decompression** (A05) — the gzip middleware buffers the
  decompressed body with no size cap (decompression-bomb DoS).
- **No rate limiting** anywhere (A04) — auth, the LLM-backed chat, and the webhook
  are all unthrottled.
- **NoSQL operator injection surface** (A03) — query params are cast `as string`
  but Express parses `?category[$ne]=` into an object that flows into Mongo.

The review also found two cases where **existing specs already mandate** a
protection the code does not implement — these are conformance fixes, folded in
here:

- Bypass auth verifier **must refuse to run in production** (`authentication`
  spec) — the factory currently selects it on `AUTH_BYPASS=true` with no
  `NODE_ENV` guard.
- The error envelope **must not leak internals** (`api-conventions` spec) — the
  error handler currently returns the raw `err.message`.

## What changes
- `api-conventions`: ADDED — restrictive CORS allowlist, rate limiting on public
  and expensive routes, bounded JSON + decompressed request bodies, secret-safe
  request logging, and rejection of query/body operator-injection. The existing
  **Standard error envelope** requirement is brought into conformance (no spec
  change, code fix).
- `email-ingestion-gmail`: MODIFIED — the **Pub/Sub webhook intake** requirement
  now verifies Google's signed OIDC token **when configured** (opt-in via
  `PUBSUB_VERIFICATION_AUDIENCE`; unverified + a boot warning until then); the
  **Sync status surface** requirement now requires the `:userId`/`link`/`unlink`
  admin routes to be gated by an internal admin credential, with non-admin callers
  rejected.
- `authentication`: brought into conformance — the bypass verifier fails fast
  under `NODE_ENV=production` (no spec change; the requirement already exists).

## Impacted capabilities
- `api-conventions` (ADDED + conformance)
- `email-ingestion-gmail` (MODIFIED)
- `authentication` (conformance only)

## Out of scope (tracked as separate changes)
- **Enforcing webhook verification in production** (fail-fast when
  `PUBSUB_VERIFICATION_AUDIENCE` is unset) — the verification capability ships here
  as opt-in; making it mandatory is follow-up `enforce-pubsub-webhook-oidc`.
- **Encrypting OAuth refresh/access tokens at rest** (A02) — needs a key-management
  design; follow-up `encrypt-oauth-tokens-at-rest`.
- **Upgrading vulnerable dependencies** (A06; `npm audit` reports 12 high) —
  follow-up `upgrade-vulnerable-dependencies`.
- **Signed/session-bound OAuth `state`** (CSRF) — needs the connect flow to carry a
  per-session nonce; follow-up `sign-oauth-state`.
- Introducing a first-class tenant role/RBAC model (the `tenancy` spec references
  `owner`/`admin`/`member`, but the model does not exist yet); the admin Gmail
  routes use an internal credential gate as an interim measure.
