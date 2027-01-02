# add-manual-transaction-entry

## Why
A tenant can only see transactions that the email pipeline extracts for them.
Cash spending, or any account the user has not connected by email, is invisible
to MyWallet today. The product needs a first-class way for a user to log a
transaction by hand so the balance, budgets, and analyses reflect their real
financial activity — not just what arrives in an inbox.

The write contract already exists: `POST /api/transactions` accepts a manual
draft and the service defaults `source` to `manual`. Two gaps remain on the
producer side:

1. `source` is persisted but never validated. A client can submit any string
   (e.g. `source: "cashh"`) and it is stored verbatim, polluting a field other
   surfaces (the row's source glyph, future per-source filtering) rely on.
2. The create endpoint's published OpenAPI body drifted from the handler: it
   documents `date`/`time` fields the controller does not read and omits
   `transactionType`, `currency`, and the `source` default — leaving the manual
   client without an accurate contract to build against.

## What changes
- `transactions-api`: ADDED — `POST /api/transactions` and
  `PATCH /api/transactions/:id` MUST validate `source` against the recognized
  set `{email, sms, manual, chat}`; an unrecognized value MUST be rejected with
  HTTP 400. When `source` is omitted on create it MUST default to `manual`.
- `transactions-api`: the create endpoint's OpenAPI documentation is corrected
  to match the handler (`transactionDate` instead of `date`/`time`, documents
  `transactionType`, `currency`, and the `source` default). Documentation-only;
  no behavior change beyond the validation above.

## Impacted capabilities
- `transactions-api` (ADDED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-manual-transaction-entry/`
(consumer), which implements the "Add transaction" entry point and form. The
backend (producer) ships first so the manual form always writes against a
validated `source` contract. See `openspec.link.json`.

## Out of scope
- Changing the `POST`/`PATCH` field set beyond `source` validation — merchant,
  amount, category, type, currency, note, and date are already accepted.
- Re-running AI extraction or de-duplication for manually entered rows.
- New transaction sources beyond the existing four.
