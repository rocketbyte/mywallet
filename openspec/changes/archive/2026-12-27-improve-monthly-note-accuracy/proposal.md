# improve-monthly-note-accuracy

## Why
The MONTHLY NOTE is producing factually wrong verdicts. A real example: a month with **$83,119 expenses** against a **$170,000 budget** generated *"expenses are already at $83,118.63, exceeding the total budget of $170,000"* — $83k does **not** exceed $170k. Two defects cause this:

1. **Inconsistent inputs (tools).** `aggregateMonthlyContext` feeds the model `totals.expenses` (live, from transaction aggregation) **and** a `budgetSnapshot.totalSpent` taken from the *stored* `Budget.totalSpent`, which is stale/0. The model sees two different "spent" numbers and is then left to compute the budget comparison itself — and gets the arithmetic wrong.
2. **Weak prompt.** The `analyze_month` prompt asks the model to *judge* "running hot / overspending against the budget snapshot" without handing it a deterministic verdict, and gives it no instruction to refuse rather than guess when data is missing or inconsistent. So it hallucinates a comparison.

This change makes the numeric verdict **deterministic** (computed in code, not by the model) and rewrites the prompt around a professional financial-analyst role with hard anti-hallucination rules and an explicit "say you can't produce an accurate report" fallback.

## What changes
- `transaction-analysis`: MODIFIED — the monthly budget snapshot's spend MUST reflect the **month's actual expenses** (`totals.expenses`), so `percentUsed` and the budget comparison are internally consistent (no stale stored value).
- `transaction-analysis`: ADDED — the aggregation MUST hand the AI step a **pre-computed budget verdict** (`remainingBudget`, `percentUsed`, and an `overBudget` boolean / `status` label). The model MUST NOT compute or assert whether the budget is exceeded; it only narrates the provided verdict.
- `transaction-analysis`: ADDED — when the inputs are insufficient or inconsistent to produce an accurate report (e.g. no transactions and no budget, or missing figures), the generated `note` MUST plainly state that an accurate report can't be produced yet, instead of inventing numbers or comparisons.
- `pipeline-config`: MODIFIED — the seeded `analyze_month` prompt MUST be rewritten as a professional financial-analyst persona that uses only the provided figures verbatim, never recomputes or invents comparisons, and follows the graceful-failure rule above.

## Impacted capabilities
- `transaction-analysis` (MODIFIED)
- `pipeline-config` (MODIFIED)

## Cross-repo
Paired consumer change in `mintly-app` (`improve-monthly-note-accuracy`): the dashboard MONTHLY NOTE card renders the backend note verbatim, including the graceful "can't produce an accurate report" message, and adds no client-side verdict of its own. See `openspec.link.json`.

## Out of scope
- Changing the daily analysis prompt or its budget snapshot.
- Adding per-category breakdowns or long-form summaries to the monthly note.
- Switching AI providers/models. (`analyze_month` keeps its configured model.)
- Recomputing/repairing the stored `Budget.totalSpent` itself — this change only fixes what the monthly note reads and reports.
