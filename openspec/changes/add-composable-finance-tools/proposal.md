# add-composable-finance-tools

**Builds on** `raise-production-quality`, which is already on `main`.
**Comes before** part 2 (agents) of `modernize-app-as-billete`, which will publish the tools defined here.

## Why
The assistant cannot answer ordinary questions about the user's own data:
- **Combined questions.** Spending by merchant for each month, an average, or the largest purchase of the year fit none of its six tools.
- **Order.** "What was the 4th transaction on December 15?" has no reliable answer. When a bank gives only the day, the time is stored as 12:00,
  and the real order is lost.
- **Counts.** One tool counts card payments as transactions and another does not. A wrong count of 31 or less is not detected.
- **Cost.** Every question takes at least two calls to the model, about $0.0006. The second only words figures that are already known.
- **Honesty.** "You have no data", "I cannot show that" and "I could not work it out" all get the same reply.

## What changes
- `chat-assistant`: two tools that combine, one that finds transactions and one that adds them up, replace `query_transactions` and
  `get_spending_summary`. Only listed fields can be read. Counts are checked, and an answer that was rejected gets one more attempt.
  Most questions take one short call, for about $0.0001.
- `transaction-pipeline`: a transaction records where its time came from, and uses the time of the email when the bank gives only the day.
  The text of the email is no longer copied into the transaction.
- `financial-insights`: a merchant written in several ways is one merchant.

## Impacted capabilities
- `chat-assistant` (ADDED, MODIFIED), `transaction-pipeline` (ADDED), `financial-insights` (ADDED)

## Out of scope
- **Access for other systems.** MCP and its keys stay in `modernize-app-as-billete`; a public API would be its own change.
- **Changing data.** The assistant still only drafts a new transaction. Drafts to edit, delete or change a budget come later.
- **Budgets of past months, card statement history, alerts and projections as tools.** They come after these two are proven.
- **Changing the database.** MongoDB stays, as the project document requires. New code only makes a later move cheaper.
- Converting currencies, financial advice, and questions that are not about the user's own data.

## Cross-repo
None. The events of the chat keep their shape, and `mintly-app` does not use the names of the tools.
