# add-user-language-preference

## Why
The mintly-app client is going multilingual (English + Spanish). A user's chosen
UI language should follow them across devices rather than living only in local
device storage, so it belongs on the account. Today the `User` record has no
language field and `/me` exposes none, so the client has nowhere to persist or
read the preference.

## What changes
- `authentication`: MODIFIED — the `User` model gains an optional `language`
  field constrained to the supported set (`en`, `es`). `GET /me` includes
  `language` when set (omitted otherwise). A new `PATCH /me` endpoint updates
  mutable account preferences — currently just `language` — validating the
  value against the supported set and rejecting anything else with `400`. The
  endpoint returns the full, updated user (same shape as `GET /me`).

## Impacted capabilities
- `authentication` (MODIFIED)

## Out of scope
- Languages beyond `en`/`es` — the enum is the single place to extend later.
- Using the stored language server-side (e.g. localizing AI notes, alerts, or
  emails). This change only stores and serves the preference; the client
  consumes it. Server-generated content stays in its current language.
- Any other editable profile fields. `PATCH /me` is introduced narrowly for
  `language`; adding `displayName` etc. is a future change.

## Cross-repo
Paired with mintly-app change `add-app-localization`, the consumer of this
field and endpoint. The client tolerates the field's absence (falls back to the
device locale), so the two changes can land independently.
