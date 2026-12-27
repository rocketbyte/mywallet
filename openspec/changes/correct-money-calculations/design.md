## Context
Month totals, budget figures and rounding were computed separately by the budget API,
the transactions API, the chat tools and the analysis activities, and they disagreed.

## Decisions
- **One module, `temporal-workflows/src/shared/money.ts`**: `round2`, `monthRange`,
  `monthTotals` and `budgetBalance`. It sits with the other code both packages share. It
  queries the database, so workflow code must not import it (activities and services only).
- **`monthBudgetFigures` lives in `shared/budget-limit.ts`** next to
  `resolveEffectiveBudget`; the analysis activities and their model tools both use it.
- **Budget figures use server local months**, as the budget screen does. The monthly
  analysis's own income and expense totals (and its month tools) stay on UTC months, as
  before: time zones are out of scope. The two are identical on a UTC server. The note's
  budget verdict takes "spent" from the budget figures, so it matches the screen.
- **Balance basis on a tie** (income equal to the budget) is `budget`.
- **Clearing the fixed mark** when a row becomes income touches that row only. Other rows
  of the same merchant are still expenses, so they keep their mark, even when the request
  also sends `isFixedExpense: false`.
- **Chat** returns what `BudgetService.getCurrent` returns. With no budget it reports
  `null` limit and remaining, not zero. Members cannot reach chat (POST is read-only for
  them), so no masking is needed there.

## Risks
- Analysis records keep the budget figures they were generated with; only new runs change.
