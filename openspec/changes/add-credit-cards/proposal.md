# add-credit-cards

**Depends on** `correct-money-calculations`: card costs use its shared totals and balance rule.

## Why
A credit card is a debt with rules, not just another spending account. Today the
app cannot say how much is due this month, how much of a payment only covers
interest, or what going over the limit costs. It also counts a card payment as a
new expense on top of the purchases it settles, so the same money is spent twice.

## What changes
- `credit-cards` (new): a tenant registers a card with its non-sensitive details,
  its terms and its latest statement. The system keeps the balance current from
  linked transactions and answers: what to pay, by when, how much of a payment is
  interest and fees, and what remains.
- `transactions-api`: a transaction can be linked to a card and marked as a card
  payment. Card payments never count as income or expense.
- `transaction-pipeline`: ingested transactions link themselves to a card by its
  last four digits.
- `budgets`: estimated card interest and penalties reduce the month's balance.

## Impacted capabilities
- `credit-cards` (ADDED)
- `transactions-api`, `transaction-pipeline`, `budgets` (ADDED requirements)

## Out of scope
- Full card numbers, CVV, PIN, or any connection to the bank or card network.
- Paying a card from the app.
- Currency conversion. Card amounts use the tenant's currency, as budgets do.
- Payment reminders by push or email (needs its own scheduled workflow).
- Advice on which card or debt to pay first.
- Regional interest methods other than the one in `design.md`.

## Cross-repo
Paired with `mintly-app/openspec/changes/add-credit-cards/`; this repo owns the
contract. See `openspec.link.json`.
