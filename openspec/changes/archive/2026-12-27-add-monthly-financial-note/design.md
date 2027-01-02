# Design — add-monthly-financial-note

## The token problem
A naive "summarize my month" feature would feed a month of raw transactions (hundreds of rows) to the model on every run. That is exactly what we want to avoid: it is the dominant token cost in the whole system and it grows with activity. The monthly note must cost roughly the same regardless of how many transactions the month contains.

## Decision: numbers from the DB, narrative from compact text
We split the work in two:

1. **Numbers** — month totals (income / expenses / net), current balance, and the budget snapshot are computed by a plain MongoDB aggregation in `aggregateMonthlyContext`. No model involvement. Deterministic and free.
2. **Narrative** — the only thing the model does is turn already-distilled text into one paragraph. Its input is:
   - the month's daily `TransactionAnalysis.summary` strings (≤31 items, each ≤200 chars, oldest-first),
   - the single numeric block from step 1,
   - at most **one** prior-month `note` for month-over-month context.

The model never receives raw transactions, daily `fullSummary` text, or suggestion bodies. Worst-case prompt size is bounded and small (~31 × 200 chars + a few numbers), and `analyze_month`'s `maxTokens` is capped low because the output is a single ≤320-char `note` — no list, no long form.

This mirrors the "history as compact context" rule the daily analysis already uses, applied one level up.

## Decision: skip the AI call when nothing changed
`aggregateMonthlyContext` computes `sourceHash` — a stable hash over the ordered daily summaries plus the numeric totals block. `persistMonthlyAnalysis` stores it. On the next run, if a `ready` row already exists for `(userId, year, month)` with an identical `sourceHash`, the workflow returns before calling the gateway. So:
- a manual re-run on an unchanged month costs **zero tokens**,
- a day on which the daily analysis added nothing new costs zero tokens,
- the model is invoked at most once per day per tenant, and only when the month actually moved.

## Decision: a daily schedule, paired with and 10 minutes after the daily analysis
The card must feel live during the month, not only update on the 1st. So the schedule fires **daily at 04:10 tenant time** — exactly 10 minutes after the 04:00 daily analysis — and always targets the *current* month. The 10-minute offset guarantees that day's daily summary is already persisted before the rollup reads it. The skip-when-unchanged rule is what makes a daily cadence cheap.

The monthly Schedule is **created together with the daily analysis Schedule**: the lazy registration helper that provisions a tenant's daily Schedule also provisions the monthly one, and the seed routine registers both per tenant. A tenant therefore never has a daily analysis without the matching monthly note. A separate workflow + schedule (rather than chaining onto `dailyTransactionAnalysisWorkflow`) keeps the two independently retryable and observable while still running as a pair.

## Decision: separate entity, not a discriminator on `TransactionAnalysis`
`MonthlyAnalysis` has a different shape (one `note`, no per-day suggestions, keyed by `(userId, year, month)`) and a different lifecycle. A separate collection keeps both read models simple and their unique indexes clean, rather than overloading `transaction_analyses` with a `period` discriminator and nullable columns.

## Failure handling
If the analyze step exhausts retries, `persistMonthlyAnalysis` still upserts a row with `status: "failed"`, a `failureReason`, and the numeric inputs populated, so the read API can distinguish "this month failed" from "no note yet" and the card can show a clear failed state instead of a stale paragraph.
