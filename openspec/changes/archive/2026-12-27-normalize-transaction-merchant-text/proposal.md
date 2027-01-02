# normalize-transaction-merchant-text

## Why
Merchant strings arrive from bank emails in inconsistent shapes — `AMAZON MARKETPLACE`, `amazon mktpl *1234`, `  Amazon   Marketplace  ` — and end up displayed verbatim to users. The mix of all-caps, trailing reference codes, surrounding punctuation, and inconsistent unicode normalisation produces an ugly transactions list and breaks naive text search/grouping. We want one canonical, presentable merchant string per transaction, decided once at write time, so every reader (list, dashboard, budget aggregation, search) sees the same value.

## What changes
- `transaction-pipeline`: MODIFIED — the extraction step MUST normalise `merchant` before handing the payload to `storeTransaction`. Normalisation = Unicode NFC → collapse internal whitespace + trim → strip leading/trailing punctuation → Title Case with a preserved-acronym list.
- `transactions-api`: MODIFIED — `POST /api/transactions` and `PATCH /api/transactions/:id` MUST apply the same normalisation to inbound `merchant` values so manual entries match pipeline-stored entries.
- One-time backfill MUST normalise all existing transaction rows so old data lines up with the new contract.

## Impacted capabilities
- `transaction-pipeline` (MODIFIED)
- `transactions-api` (MODIFIED)

## Out of scope
- Normalising `note` (user-authored free text) or AI-generated long descriptions.
- Frontend-side re-casing — frontend MUST display merchant as received (covered in the paired mintly-app change).
- Merchant aliasing / canonical merchant dictionary (`AMZN MKTP` → `Amazon`). That is a separate future change.
- Changing the deduplication key — dedup still keys on `(userId, emailId)`, not on normalised merchant.

## Cross-repo
Paired with `mintly-app/openspec/changes/normalize-transaction-merchant-text/`. See `openspec.link.json` for the linkage record. Backend ships first so the frontend can rely on the normalised string when it ships.
