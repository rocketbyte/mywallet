# adopt-canonical-category-taxonomy

## Why
There are two mismatched category taxonomies. The extractor emits capitalized labels (`Food`, `Transport`, `Bills`, `Healthcare`, `Travel`, `Education`, `Personal`, `Other`, plus legacy `Subscription`/`Transfer`), while the frontend keys are lowercase and a different set (`food`, `groceries`, `transport`, `services`, `home`, `health`, `entertainment`, `shopping`, `income`, `other`). Because the two never line up — different members AND different casing — category-keyed lookups miss: every transaction renders the "other" icon, and budget per-category spend (budget keys vs transaction categories) never matches either.

This change establishes ONE canonical category taxonomy as the shared contract, stored as stable lowercase machine keys. The extractor emits these keys directly (not display labels), and existing stored categories are migrated to them.

## Canonical taxonomy (machine keys)
`food`, `groceries`, `transport`, `travel`, `shopping`, `bills`, `housing`, `health`, `entertainment`, `subscriptions`, `education`, `personal`, `income`, `transfer`, `other`.

Keys are the stored/contract value; display labels and emoji are presentation-only (owned by the client).

## What changes
- `transaction-pipeline`: MODIFIED — the extraction step MUST classify each transaction's `category` as one of the canonical lowercase keys (not capitalized labels), defaulting to `other` when unsure. The `extract_transaction` prompt's category enum MUST be the canonical keys.
- `transactions-api`: MODIFIED — `Transaction.category` MUST be one of the canonical keys; the API surfaces that value verbatim. A one-time migration MUST map existing stored values (`Food`→`food`, `Bills`→`bills`, `Healthcare`→`health`, `Travel`→`travel`, `Subscription`→`subscriptions`, `Transfer`→`transfer`, case-insensitive, etc.) to the canonical keys, and budget category keys (`services`→`bills`, `home`→`housing`) likewise.

## Impacted capabilities
- `transaction-pipeline` (MODIFIED)
- `transactions-api` (MODIFIED)

## Cross-repo
Paired consumer change in `mintly-app` (`adopt-canonical-category-taxonomy`): the client `CATEGORIES` map is rekeyed to the canonical set (labels/emoji/colors), a `resolveCategoryKey` normalizer handles any legacy/foreign value, and all category rendering flows through it. See `openspec.link.json`.

## Out of scope
- Re-running AI extraction on historical emails — the migration only relabels stored category strings; it does not re-classify.
- Per-category budget recompute logic itself (only the key vocabulary changes; aggregation already groups by `category`).
- Adding brand-new categories beyond the canonical set above.
