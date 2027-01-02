# localize-generated-alerts

## Why
Over-budget alerts are composed server-side in English regardless of the user's
language preference, so a Spanish user sees "Shopping budget exceeded" in their
otherwise-Spanish app. Alerts are short, deterministic templated strings — exactly
the kind of copy the backend already localizes with a literal catalog (see
`analysis-i18n`). This change renders generated alert copy in the data owner's
preferred language.

## What changes
- `alerts` (MODIFIED): the `title` and `body` of a generated `over` alert are rendered
  in the data owner's stored language (`en` | `es`, defaulting to English when unset),
  including a localized category name. Copy is localized **at generation time** from a
  backend catalog — the same approach as the analysis reports. Alerts already stored keep
  the language they were generated in; only newly generated alerts follow the current
  preference.

## Impacted capabilities
- `alerts` (MODIFIED)

## Out of scope
- Re-localizing existing alerts when the user switches language — generated copy is a
  snapshot, consistent with how analysis notes behave. (If live re-translation is wanted,
  a render-time approach storing structured params is the alternative — a separate change.)
- Localizing manually-created (`POST /api/alerts`) or chat-authored alerts, whose text is
  author-supplied, not templated.
- Number/currency formatting per locale (decimal separators, symbol placement) — amounts
  keep their current `$1,234.00`-style formatting in both languages.
- Adding languages beyond the supported `en` | `es` set.

## Cross-repo
None. Backend-only. The frontend already renders `title`/`body` verbatim, so no app
change is required — a localized alert simply arrives pre-translated.
