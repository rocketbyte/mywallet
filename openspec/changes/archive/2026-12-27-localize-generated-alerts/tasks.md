# Tasks — localize-generated-alerts

## Implementation
- [x] Add Spanish category labels + a `localizedCategoryLabel(key, language)` helper
      (case-insensitive, English fallback) to `shared/categories.ts`.
- [x] Add `shared/alert-i18n.ts`: `resolveLanguage(value)` (→ `en | es`, default `en`) and
      `overBudgetAlertCopy(language, { category, spent, limit, percentage, currency })`
      returning localized `{ title, body }`.
- [x] `evaluateBudgetAlert` selects the data owner's `language` alongside `alertPreferences`
      (one query) and composes the alert via `overBudgetAlertCopy`.

## Tests
- [x] `alert-i18n`: English and Spanish `over` copy render the expected strings and localized
      category name (incl. case-insensitive `"Other"`).
- [x] `evaluateBudgetAlert`: a user with `language: 'es'` gets a Spanish alert; a user with no
      language (or English) gets English.
- [x] Regression: budget-alert (7), manual-path (3), store-dedup (6) suites still pass;
      `tsc -b` clean across all packages.
