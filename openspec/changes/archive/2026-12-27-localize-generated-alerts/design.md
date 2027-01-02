# Design — localize-generated-alerts

## Approach: generation-time localization (backend catalog)

The backend already localizes deterministic report strings from a literal catalog
(`analysis-i18n.ts`), noting: *"The backend has no i18n runtime — with two supported
languages a literal catalog is the whole solution."* Alerts follow the same model:

- The alert composer picks the language and renders the final `title`/`body` when the
  alert is created, storing plain localized strings. The `alerts` `{title, body}` contract
  is unchanged, so the frontend keeps rendering them verbatim — no app change.
- Language is the **data owner's** `User.language`, resolved to `en | es` and defaulting to
  English when unset. Alerts belong to the wallet owner, so their language governs (the
  same account whose `alertPreferences` gate generation).

### Consequence (accepted)
Copy is a snapshot of the language at generation time. Switching language later does not
re-translate existing alerts — new ones use the new language. This matches analysis notes.
A render-time alternative (store `templateKey` + params, translate in the app) would follow
live switches but requires an alert data-model change and back-compat for existing text
rows; deferred unless live re-translation is explicitly wanted.

## Localized category name

The alert names a category, so the category must be localized too. `categories.ts` (the
taxonomy owner) gains a Spanish label map and a `localizedCategoryLabel(key, language)`
helper. Lookup is case-insensitive so a stored `"Other"` (the pipeline's default, capitalized)
still resolves. Unknown keys fall back to the raw value. This also upgrades the English copy
to a proper display label ("Shopping" instead of the raw key "shopping").

## Where it runs

`evaluateBudgetAlert` already fetches the data owner's `User` to read `alertPreferences`.
It now selects `language` in the same query (no extra round-trip) and passes it to the new
`overBudgetAlertCopy(language, params)` composer in `alert-i18n.ts`. `dedupeKey` stays keyed
on the raw stored category, so idempotency is unaffected by language.

## Money formatting

Amounts keep the existing symbol-prefixed `$530.00` format in both languages. Locale-aware
number formatting (comma decimals for Spanish) is out of scope — it is presentation polish,
not translation, and mixing separators in a backend string risks more confusion than it
resolves.
