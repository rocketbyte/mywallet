# Tasks — normalize-transaction-merchant-text

## Implementation
- [x] Add a pure `normalizeMerchant(raw: string): string` helper with the documented rule order: NFC → collapse-whitespace + trim → strip-surrounding-punctuation → Title Case with preserved acronyms.
- [x] Define the preserved-acronym list (initial set: `USA`, `NYC`, `LA`, `ATM`, `POS`, `USD`, `EUR`, `DOP`, `LLC`, `INC`, `CO`, `BBQ`, `DIY`, `IT`, `AI`). Keep it as a const so it's easy to extend.
- [x] Call `normalizeMerchant` inside the `extractTransactionData` activity, right after the typed-payload coercion and before the activity returns.
- [x] Call `normalizeMerchant` in the create and patch handlers of `transactions-api` for any inbound `merchant` value.
- [x] Write a one-time backfill script (idempotent, paged by `_id`) that rewrites `merchant` on every existing transaction row through `normalizeMerchant`.
- [ ] Run the backfill against the dev database and spot-check 20 rows.

## Tests
- [x] Unit tests for `normalizeMerchant` covering: all-caps input, mixed case, multiple internal spaces, leading/trailing punctuation, accented characters (NFC), preserved acronyms, idempotency (`f(f(x)) === f(x)`).
- [ ] Pipeline test: feed a fixture email through `extractTransactionData` and assert the stored transaction's `merchant` is normalised.
- [ ] API tests: `POST /api/transactions` and `PATCH /api/transactions/:id` with raw merchant strings return normalised values in the response and persist normalised values.

## Cross-repo handoff
- [ ] Backend deploy MUST land before the mintly-app side is archived, so the frontend's display-as-received contract is always backed by normalised data.
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
