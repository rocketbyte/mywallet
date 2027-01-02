# persist-theme-preference

## Why
The app's light/dark theme is currently derived from the device OS scheme and an
in-memory toggle, so the choice is lost between sessions and never follows the
account across devices. The user's theme choice must be stored server-side as an
account-level preference — exactly like the existing `language` preference — so
any client can read and update it through the API.

## What changes
- `tenancy`: ADDED — the user record carries an optional `theme` preference
  (`light` | `dark`). `GET /api/me` returns it; `PATCH /api/me` accepts it and
  rejects any other value. An unset preference means `light` (the dark-mode
  switch defaults to off).

## Impacted capabilities
- `tenancy` (ADDED)

## Out of scope
- Per-wallet or per-tenant theming — the preference is account-scoped (per user),
  like `language`.
- Any additional theme values (system/auto, high-contrast, custom palettes).
- Frontend rendering behavior — covered by the paired mintly-app change.

## Cross-repo
Paired with `mintly-app/openspec/changes/persist-theme-preference/` (this repo is
the producer of the API contract). See `openspec.link.json` for the linkage record.
