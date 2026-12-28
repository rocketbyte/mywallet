# inherit-fixed-expense-on-ingestion

## Why
Fixed expenses recur. Once a user marks last month's rent or subscription as a
fixed expense, this month's identical charge is obviously the same commitment —
yet today it lands unflagged, and the user has to mark it again every month. The
system already knows the shape of a fixed expense (its signature) and which past
transactions carry the flag; it should apply that knowledge automatically when a
new transaction is ingested.

So at ingestion time — regardless of source (email pipeline, manual entry, chat)
— a new transaction SHOULD inherit the fixed-expense flag when the user's
**previous calendar month** already contains a transaction with the same
fixed-expense signature that is marked fixed. This makes the flag "stick" across
months without re-marking, and complements the existing propagation (which works
backward over recent history when a user marks one occurrence).

## What changes
- `transactions-api`: ADDED — on manual create (`POST /api/transactions`), when
  `isFixedExpense` is not explicitly set to `true`, the new transaction MUST be
  flagged fixed if the previous calendar month (relative to its
  `transactionDate`) contains a transaction with the same signature (category +
  amount + merchant) that is marked `isFixedExpense`.
- `transaction-pipeline`: ADDED — the store step MUST apply the same inheritance
  rule before persisting a pipeline-extracted transaction.

The signature is the same one used elsewhere for fixed expenses (category +
amount + merchant; note ignored), so the rule is centralised in one shared helper
called by both ingestion paths.

## Impacted capabilities
- `transactions-api` (ADDED)
- `transaction-pipeline` (ADDED)

## Out of scope
- Frontend changes — the flag is computed server-side and already rendered.
- Looking back further than the immediately-previous calendar month.
- Changing the signature or the existing mark/propagation behavior.
- Cross-tenant matching (inheritance is strictly per user).
