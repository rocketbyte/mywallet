# Design — raise-production-quality

## Decisions
1. **Work in phases, commit in phases.** tasks.md is ordered so the build and the tests
   pass after every phase.
2. **Amounts stay as numbers with two decimals.** Below 10^10 a double holds cents
   exactly enough that rounding each total once gives the right cent. Rounding happens
   only in `shared/money.ts`. No data migration.
3. **Only one currency is added up.** Totals cover the tenant's currency. Others are
   returned beside it, never converted and never hidden.
4. **Code calculates, the model explains.** Every figure, comparison and anomaly is
   computed and tested without a model. A prompt receives the results.
5. **The assistant never writes.** It proposes; the app saves after the user confirms.
6. **Existing responses keep their fields.** New fields are added, so the app version
   already published keeps working.
7. **No new infrastructure.** No cache server or queue; MongoDB and Temporal are enough.

## Formulas
All days and months are in the tenant's timezone. Card payments are excluded from income
and expenses, as `add-credit-cards` defines. Percentages have one decimal.

| Figure | Formula | When it cannot be computed |
|---|---|---|
| Net | income − expenses | — |
| Savings rate | net ÷ income | `null` when income is 0 |
| Comparison | same number of days of the previous month, capped at its last day | `null` when the previous value is 0 |
| Current daily rate | variable spending so far ÷ days elapsed, today included | — |
| Usual daily rate | variable spending ÷ days, over the last 3 complete months with data | absent: use the current rate alone |
| Expected daily rate | w × current + (1 − w) × usual, with w = days elapsed ÷ days in month | — |
| Projected expenses | variable so far + expected rate × days left after today + max(fixed commitment, fixed posted) | `null` in the first 4 days without a usual rate |
| Reserved for fixed | max(0, fixed commitment − fixed posted) | — |
| Safe to spend per day | max(0, balance − reserved for fixed) ÷ days left, today included | `null` with neither a budget nor income |
| Unusual category | this month so far > 1.25 × the average of the same days in the last 3 months, **and** the excess is at least 5% of all expenses | needs 2 past months with data |
| Recurring charge | same merchant, at least 3 charges 25–35 days apart, amounts within 10% of their median, last one at most 40 days ago | — |
| Card use | amount owed ÷ limit, per card and overall; a credit balance counts as 0 | — |

"Balance" is the existing `budgetBalance`: the higher of income and budget, minus costs.

Worked example for the projection: day 10 of 30, variable spending 6,000, usual rate 400,
fixed commitment 9,000 of which 5,000 is posted. Current rate 600, w = 1/3, expected rate
466.67. Projection = 6,000 + 466.67 × 20 + 9,000 = **24,333.33**.

## Card charges the bank announces
An alert for a card's interest or late fee is stored as an expense, and the card
calculator estimates the same charge. The alert replaces the estimate:
- An alert belongs to the cycle that closed at most 5 days before it, or else to the open one.
- Announced interest replaces the estimated interest. An announced fee replaces the late and
  over-limit fees. Loan interest stays estimated: banks do not announce it apart.
- `cardCosts` leaves the replaced part out, because the transaction already counts as an expense.
- It is recognized by the name the alert gives (`shared/bank-charge.ts`). A yearly fee is an
  ordinary expense.

## Contract: `GET /api/insights/summary?startDate&endDate`
```jsonc
{
  "period": { "startDate": "2026-12-01", "endDate": "2026-12-27", "timezone": "America/Santo_Domingo", "isCurrentMonth": true },
  "currency": "DOP",
  "cashFlow": { "income": 0, "expenses": 0, "net": 0, "savingsRate": null, "fixed": 0, "variable": 0, "count": 0 },
  "otherCurrencies": [{ "currency": "USD", "income": 0, "expenses": 0, "count": 0 }],
  "comparison": { "startDate": "", "endDate": "", "income": 0, "expenses": 0, "expensesChangePct": null },
  "categories": [{ "category": "food", "spent": 0, "sharePct": 0, "previous": 0, "changePct": null, "isUnusual": false }],
  "topMerchants": [{ "merchant": "", "spent": 0, "count": 0 }],
  "daily": [{ "date": "2026-12-01", "income": 0, "expenses": 0 }],
  "budget": { "total": 0, "spent": 0, "percentUsed": 0, "balance": 0, "balanceBasis": "budget" },
  "forecast": { "projectedExpenses": null, "safeToSpendPerDay": null, "reservedForFixed": 0, "daysLeft": 5, "status": "under" },
  "recurring": { "monthlyTotal": 0, "items": [{ "merchant": "", "amount": 0, "nextExpectedDate": "" }] },
  "upcoming": [{ "kind": "fixed", "label": "", "amount": 0, "dueDate": null, "cardId": null }],
  "cards": { "owed": 0, "limit": 0, "usePct": 0, "dueThisMonth": 0, "monthCosts": 0 },
  "recent": [],
  "unreadAlerts": 0,
  "needsReview": 0
}
```
- `budget` and `forecast` are `null` outside the current month. `budget` is masked as in
  `GET /api/budgets/current` when the wallet hides it from members; `forecast` is then `null`.
- `forecast.safeToSpendPerDay` is `null` only without a budget **and** without income.
- `budget.percentUsed` is `null` too when hidden: with `spent` it would reveal the total.
- `upcoming` holds fixed expenses not yet posted this month and card payments due in the
  next 30 days (`kind: "card"`). At most 10, earliest first, undated last.
- `categories` holds all with spending; `topMerchants` at most 5; `recent` the 4 latest transactions of the period, as the list returns them.

## AI budgets
Tokens are estimated as characters ÷ 4 when the provider does not report them.

| Feature | Limit per call | Calls |
|---|---|---|
| Assistant: instructions and tools | 1,200 tokens | at most 3 tool steps per message |
| Assistant: history | last 6 turns, 1,500 tokens | |
| Assistant: one tool result | 4,000 characters, whole rows only | |
| Classify an email | first 1,500 cleaned characters | 0 when a rule already decides |
| Extract a transaction | 4,000 cleaned characters around the amounts | 1, plus 1 retry for invalid output |
| Daily and monthly analysis | facts computed in code, raw rows capped at 40 | at most 2 |

Instructions come first and never change within a day; the date and the user's data come
last. Providers that reuse a repeated prompt start can then do so.

## Notes from building
- **Two calls win over a retry.** When the first analysis call was a lookup and the text of the
  second fails the figure check, there is no third call: the text built from the figures is stored.
- **The assistant withholds a sentence** when it has a figure or date that is not in the data. A
  figure only the user wrote may be repeated in a question, never confirmed in an answer. The
  check runs sentence by sentence so that answers still stream.
- **`propose_transaction` is offered only when the message has an amount that can be paid**, not
  a number of days or a percentage. The draft takes the currency written beside the amount, and
  code writes the reply after a proposal.
- **An email that gives orders to the model always gets `needsReview`.** The orders are removed
  before the model reads it.
- **Gmail reading position.** `historyId` is kept across runs and renewals. A mailbox feeds only
  the last wallet that linked it, and linking a different mailbox ends the old run. When Google no
  longer has the position (404), recent messages are read instead: 30 days, at most 200.
- **The weekly restart of the Gmail workflow was broken** before this change: `ContinueAsNew` was
  caught as an error, so a mailbox stopped syncing after 7 days or 5,000 events. A replay test
  covers it.

## Review checklist for the final pass
Tenant scope · input validated · errors in the standard shape · nothing private in logs ·
index used · dates in the tenant's timezone · one currency per total · no duplicated rule ·
no unused export · Temporal activities safe to retry · test names the rule it protects.
