# raise-production-quality

**Depends on** `add-credit-cards`: insights use its card figures and its shared money rules.

## Why
The numbers are stored correctly but answer few useful questions, and some answers are off:
- Months follow the server's clock. A purchase on November 30 at 9 pm in Santo Domingo
  counts in December.
- Totals add amounts in different currencies as if they were one.
- The month-end projection multiplies the first days of the month, so one large purchase
  on day 2 predicts a disaster.
- "Safe to spend" uses the budget while the balance uses the higher of income and budget,
  so the two can disagree on the same screen.
- Transactions cannot be filtered by type, amount, card or currency, and a filtered list
  has no total.
- The assistant sends its tool list and long results again on every step, and nobody can
  see how many tokens each feature uses.

## What changes
- `financial-insights` (new): one request returns everything the app needs to explain a
  period: cash flow, comparison, forecast, unusual spending, recurring charges, upcoming
  payments and card debt.
- `tenancy`: a tenant has a timezone; months, days and schedules follow it.
- `transactions-api`: useful filters, sorting, and totals for the whole filtered set.
- `chat-assistant`: fewer tokens, answers taken from computed figures, and a proposal the
  user confirms instead of a silent write.
- `transaction-analysis`, `transaction-pipeline`: figures and anomalies computed in code,
  shorter prompts, results checked against the source, usage recorded.
- `api-conventions`, `email-ingestion-gmail`: one standard for access, validation, errors,
  logs, stored credentials and shutdown, applied to every endpoint.
- Code health: linting, dependency updates, dead code removed, duplicated rules merged.

## Impacted capabilities
- `financial-insights` (ADDED)
- `tenancy`, `api-conventions`, `email-ingestion-gmail`, `transactions-api`,
  `chat-assistant`, `transaction-analysis`, `transaction-pipeline` (ADDED requirements)

## Out of scope
- Currency conversion, investment advice, bank connections.
- Changing the AI vendor, or training a model.
- Changing the credit card interest rules in `add-credit-cards`.
- Moving stored amounts to another database type (see design.md, decision 2).

## Cross-repo
`mintly-app` has the matching change. Deploy this one first.

## Before release (owner)
These need production access or a real account, so they are not builder tasks:
- Set `TOKEN_ENCRYPTION_KEY` and the Pub/Sub audience and service account in production.
  The API refuses to start there without them.
- Set `DEFAULT_TENANT_TZ` for tenants that have not chosen a timezone.
- Run `npx tsx scripts/sync-indexes.ts` once. The old text index on emails blocks the new one
  until then. Add `--dry-run` first to see what it would change.
- Set `CHAT_DAILY_TOKEN_LIMIT` if the default daily limit does not suit you.
- Run the prompt seed with `--force` for the steps this change edits.
- Run `npm run eval:ai` once against the real gateway and read the report.
- Link a Gmail account and confirm that a new bank email arrives.
