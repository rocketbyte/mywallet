# add-sender-watchlist

## Why
Every email that reaches the system — via the Gmail webhook (sync path) or a
scheduled search — is passed to the AI transaction pipeline, whose first step is
an LLM classification call. Most inbox traffic is not bank mail, so the majority
of AI spend goes to classifying newsletters, receipts, and personal mail as
"not a transaction". The user knows exactly which senders carry their bank
alerts; a per-tenant **sender watchlist** lets the system gate emails *before*
any AI call, so only mail from known transaction senders is ever classified.

## What changes
- `sender-watchlist` (NEW capability): a per-tenant list of watched senders —
  exact addresses or whole domains — with a REST CRUD surface
  (`GET/POST /api/senders`, `DELETE /api/senders/:id`), normalization and
  validation rules, and strict tenant isolation.
- `email-processing-workflow` (MODIFIED): before starting the per-email AI
  pipeline child workflow, the workflow loads the tenant's watchlist once and
  skips every email whose sender does not match. Skipped emails are recorded on
  the email row and counted in the batch result; they are never sent to the AI.
  An empty watchlist means **no** email is sent to the AI.
- Backfill (implementation): a one-off script populates each existing tenant's
  watchlist from stored data — the distinct senders of emails that previously
  produced a transaction — so current users see their list pre-populated and
  ingestion continues seamlessly.

## Impacted capabilities
- `sender-watchlist` (ADDED)
- `email-processing-workflow` (MODIFIED)

## Cross-repo
Paired with `mintly-app/openspec/changes/add-sender-watchlist/` (consumer),
which adds the settings management UI and the onboarding step. Producer ships
first: the backfill script MUST run against production before (or immediately
after) the workflow gate deploys, so existing users are not cut off. See
`openspec.link.json` and `design.md` for the rollout order.

## Out of scope
- Scoping the Gmail *fetch* itself by sender (`from:` search operators / watch
  filters) — the authoritative gate is in the workflow; narrowing the fetch is a
  future bandwidth optimization, not a correctness requirement.
- Retroactively reprocessing previously-skipped emails when a sender is added
  later (can be triggered manually via the existing workflow API).
- Sender *suggestions* derived from unprocessed stored emails (nice-to-have,
  separate change).
- Outlook or other providers (the watchlist is provider-agnostic by design;
  only Gmail ingestion exists today).
