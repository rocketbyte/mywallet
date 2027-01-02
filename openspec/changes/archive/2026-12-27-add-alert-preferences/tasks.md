# Tasks — add-alert-preferences

## Backend (mywallet — producer)
- [x] Add `alertPreferences?: { overBudget?, largeTransaction?, lowBalance?, weeklySummary? }`
      (booleans) to the `User` model.
- [x] `GET /me` returns a fully-resolved `alertPreferences` (each unset key → `true`).
- [x] `PATCH /me` accepts a partial `alertPreferences`, validates each key is boolean, and
      merges over the stored value (unspecified keys unchanged, via dotted `$set` paths).
- [x] Gate over-budget generation: `evaluateBudgetAlert` loads the data owner's
      `alertPreferences.overBudget` and short-circuits (no alert) when it is `false`.
      Unset preference is treated as enabled.

## Backend tests
- [x] `/me` resolves all-true defaults; partial `PATCH` merges; successive patches merge;
      non-boolean rejected (controller test).
- [x] Pure helpers `resolveAlertPreferences` / `parseAlertPreferencesPatch`.
- [x] Over-budget generation suppressed when `overBudget` is `false`, fires when true/unset.
- [x] Regression: store-dedup, budget.service, auth theme/language suites still green.

## Cross-repo handoff
- [ ] Ship this producer (accept `alertPreferences` on `PATCH /me`) before the app sends it.
- [ ] Archive both change folders the same day.
