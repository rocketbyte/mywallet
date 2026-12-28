# Tasks — harden-api-security

## Config
- [x] `environment.ts`: add `cors.allowedOrigins` (`CORS_ALLOWED_ORIGINS`/`ALLOWED_ORIGINS`), `admin.apiKey` (`ADMIN_API_KEY`), `pubsub.verificationAudience` (`PUBSUB_VERIFICATION_AUDIENCE`), `pubsub.serviceAccountEmail` (`PUBSUB_SERVICE_ACCOUNT_EMAIL`), `bodyLimits` (`MAX_JSON_BYTES`, `MAX_DECOMPRESSED_BYTES`).
- [x] Warn at startup (not fail-fast) when `NODE_ENV=production` and the Pub/Sub verification audience is missing — verification is opt-in for now (fail-fast deferred to `enforce-pubsub-webhook-oidc`).
- [x] `.env.example`: document the new vars.

## A07 — Webhook OIDC verification (email-ingestion-gmail)
- [x] Add `requirePubSubOIDC` middleware using `google-auth-library` `verifyIdToken` (issuer accounts.google.com, configured audience, optional service-account email).
- [x] Skip verification when unconfigured (opt-in, any env); when configured, reject (401) on invalid/missing token before the controller.
- [x] Mount on `POST /gmail/webhook`.

## A01 — Admin-route gate (email-ingestion-gmail)
- [x] Add `requireAdminKey` middleware: constant-time compare `x-admin-key` vs `ADMIN_API_KEY`; deny (403) when unset (fail closed).
- [x] Mount on `/gmail/status/:userId`, `/gmail/link`, `/gmail/unlink/:userId`. Leave `/gmail/status/me` on normal auth.

## A05 — CORS allowlist (api-conventions)
- [x] Replace `cors()` with origin-allowlist callback from `CORS_ALLOWED_ORIGINS`; allow no-Origin; deny unknown origins; empty+prod = deny, empty+dev = allow-all (logged).

## A05 — Bounded bodies (api-conventions)
- [x] `express.json({ limit })` from config.
- [x] Gzip middleware: enforce `MAX_DECOMPRESSED_BYTES`, destroy stream + 413 on overflow.

## A09 — Secret-safe logging (api-conventions)
- [x] `redact()` helper (denylist of secret keys, deep).
- [x] Apply in the request-logging middleware and the webhook controller's body log (both via `redact`).

## A03 — NoSQL operator rejection (api-conventions)
- [x] `scalarParam()` helper in `request.utils.ts` (string-only, else undefined).
- [x] Apply to `category`/`search`/`startDate`/`endDate` (transactions) and `from`/`to` (analyses) list-query params that reach Mongo.

## A04 — Rate limiting (api-conventions)
- [x] Add `express-rate-limit` dependency.
- [x] Baseline limiter on all routes; stricter limiter on `/gmail/webhook`, OAuth callback, and `POST /chat`. 429 uses the standard error envelope.

## Conformance fixes (existing specs)
- [x] `error-handler.ts`: return `{ error: 'InternalServerError', message: 'Something went wrong' }` (HTTP 500) in production; honor typed `status`/`statusCode`; stack logged server-side only.
- [x] `auth.factory.ts`: throw when `authBypass && NODE_ENV==='production'` (satisfies existing authentication spec).

## Verification
- [x] `tsc` build passes for `backend-apis`.
- [x] Unit tests for `redact()` and `scalarParam()` (7 new tests). Full suite green (91 pass).
- [ ] Manual: spoofed webhook → 401; non-admin `:userId` → 403; cross-origin from unknown origin blocked; gzip bomb → 413.

## Follow-up (separate changes)
- [ ] `encrypt-oauth-tokens-at-rest`, `upgrade-vulnerable-dependencies`, `sign-oauth-state` (see proposal).
