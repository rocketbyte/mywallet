# add-monthly-expenses-view

**Depends on** `add-credit-cards` and `raise-production-quality`: it reuses their card calculator, money rules and insights.

## Why
A user cannot answer three ordinary questions about a month:
- How much did I spend in total, and how much of it was **not** on a credit card?
- What did my cards add in **interest**, on top of what I bought?
- What happens **if I do not pay** them? Today only the next statement is estimated, one card at a time.

## What changes
- `financial-insights`: one request returns a month's expenses without cards and on cards, what is paid every month, the
  interest of the month (charged, and what would be added without paying), and the last six months to compare.
- `credit-cards`: a projection of up to 12 months over all cards, paying everything, the minimum or nothing.
- `transactions-api`: a filter for what was paid with a card and what was not, so that each figure opens its transactions.

This completes "calculate income, expenses, and balances" and "configurable time ranges" of the project requirements (3.5).

## Impacted capabilities
- `financial-insights`, `credit-cards`, `transactions-api` (ADDED)

## Out of scope
- Any new way to calculate interest: the rules of `add-credit-cards` stay as they are.
- Advice on which card to pay first, refinancing, or credit scores.
- Guessing future purchases, or changes of rate.
- New alerts, and new tools for the assistant.
- Changing `cashFlow.expenses`, the budget or the balance. Estimated interest still never becomes a transaction.

## Cross-repo
`mintly-app` has the matching change. Deploy this one first.
