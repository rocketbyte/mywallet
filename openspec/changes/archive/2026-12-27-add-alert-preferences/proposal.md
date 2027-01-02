# add-alert-preferences

## Why
The Plan screen's "Alerts" section shows four toggles — over-budget, large
transaction, low balance, weekly summary — but every switch is hardcoded on and
wired to nothing, so the choice neither persists nor has any effect. Now that
over-budget alerts actually generate (`add-category-budget-alerts`), the user needs
a durable way to turn them off. This change makes the toggles real: it stores a
per-account alert-preferences object and gates over-budget generation on it.

Preferences are **personal to the account**, following the same `/me` pattern as
`theme` and `language`. In a shared wallet, alerts belong to the account that owns
the data (the wallet owner); tenant members do not receive that account's alerts,
so this setting is not a shared/tenant-level control.

## What changes
- `alerts` (MODIFIED): introduce a per-account `alertPreferences` object with the
  keys `overBudget`, `largeTransaction`, `lowBalance`, `weeklySummary` (all boolean,
  each defaulting to enabled when unset). It is read on `GET /me` and updated via
  `PATCH /me`, alongside the existing `theme`/`language` preferences. Over-budget
  alert generation MUST be suppressed when the data owner's `overBudget` preference
  is disabled. The other three keys are persisted but inert until their alert
  features exist.

## Impacted capabilities
- `alerts` (MODIFIED)

## Out of scope
- Building large-transaction, low-balance, or weekly-summary alert generation — only
  their preference flags are stored, ready for a later change.
- Tenant/wallet-level alert settings shared across members — preferences are
  per-account by design.
- Per-category alert opt-outs — the toggle is a single global switch per alert kind.

## Cross-repo
Paired with `mintly-app/openspec/changes/add-alert-preferences/` (consumer), which
makes the four Plan-screen switches controlled and persists them via `PATCH /me`.
Producer ships first so the `/me` contract accepts `alertPreferences` before the app
sends it. See `openspec.link.json`.
