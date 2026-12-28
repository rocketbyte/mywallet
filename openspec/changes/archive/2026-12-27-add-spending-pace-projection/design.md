# Design — add-spending-pace-projection

## The model
All figures are for the selected period's date range and anchored on the server's
current date (`now`).

- `variableExpenses` — non-fixed debit total in range (already on the balance).
- `debits` — all expense total in range. `periodFixed = max(0, debits − variableExpenses)`.
- `daysElapsed = now.getDate()`, `daysInMonth = lastDayOfMonth(now)` — same
  month-progress basis the dashboard already uses (day 7 ⇒ ÷7).
- `dailyAverage = variableExpenses / daysElapsed` — variable daily burn.
- `projectedExpenses = dailyAverage × daysInMonth` — projected variable spend by
  month end (this is the "Projected" stat shown in place of "Remaining").
- `variableBudget = max(0, budgetLimit − periodFixed)` — budget left for variable
  spend after fixed commitments (`budgetLimit` = current monthly `totalBudget`).
- `expectedDailyAverage = variableBudget / daysInMonth` — the sustainable rate.

### Status (drives the Daily avg colour)
`ratio = projectedExpenses / variableBudget` (≡ dailyAverage / expectedDailyAverage):

| status | condition          | colour  |
|--------|--------------------|---------|
| under  | ratio ≤ 1.0        | green   |
| near   | 1.0 < ratio ≤ 1.15 | amber   |
| over   | ratio > 1.15       | red     |
| none   | no budget set      | neutral |

`projectedExpenses ≤ variableBudget` is equivalent to "projected *total* spend
(variable + fixed) ≤ budget", so the colour answers "will I finish the month
within budget at this pace?".

## Why backend
The status needs both transaction data (variable/total expenses, range-filtered)
and the budget. A dedicated endpoint composes `getBalance` + the current budget
and runs one pure `computeSpendingPace(...)` function (no IO → unit-testable). The
client only renders.

## Why these defaults
- Reference is the **variable** budget (budget − fixed), so committed costs don't
  count against the discretionary pace.
- 15% (`1.15`) amber band: a small, intuitive "watch out" margin before red.
- `none` when no budget: we never colour-judge without a target.
