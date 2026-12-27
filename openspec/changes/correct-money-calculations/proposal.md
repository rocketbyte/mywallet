# correct-money-calculations

## Why
The balance is always budget minus spending, so someone who earned more than they
budgeted sees less money than they have. A review of the other totals found figures
that disagree with each other for the same month.

## What changes
- `budgets`: the balance starts from the month's income when it is higher than the budget.
- `transactions-api`: spending pace always measures the current month; turning an expense
  into income clears its fixed-expense mark.
- `transaction-analysis`: budget figures use live spending and the carried-forward budget.
  The daily analysis read a stored total that nothing updates.
- `chat-assistant`: the budget answer uses the same budget as the rest of the app. It read
  a setting that was never found, so it reported a limit of zero.

## Impacted capabilities
- `budgets`, `transactions-api`, `transaction-analysis`, `chat-assistant` (ADDED requirements)

## Out of scope
- Currency conversion and per-user time zones.
- Changing the budget cap, category limits or spending pace to follow income: they stay a plan.

## Cross-repo
Paired with `mintly-app/openspec/changes/correct-money-calculations/`; this repo is the producer.
