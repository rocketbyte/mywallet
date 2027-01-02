# Transaction Analysis — Delta

## ADDED Requirements

### Requirement: Monthly budget verdict is computed deterministically, not by the model
`aggregateMonthlyContext` MUST hand the AI step a pre-computed budget verdict so the model never performs the budget comparison itself. When a budget exists for the month, the inputs MUST include: `totalBudget`, the month's actual `spent` (equal to `totals.expenses`), `remainingBudget = totalBudget − spent`, `percentUsed = spent ÷ totalBudget × 100`, and a boolean `overBudget = spent > totalBudget`. The model MUST be instructed to state the budget standing using ONLY these values and MUST NOT assert that the budget is exceeded unless `overBudget` is true.

#### Scenario: Under-budget month is not reported as exceeded
- **Given** a month with `totals.expenses = 83118.63` and `totalBudget = 170000`
- **When** the monthly note is generated
- **Then** the inputs carry `overBudget = false` and `remainingBudget = 86881.37`, and the note MUST NOT claim the budget was exceeded or overspent

#### Scenario: Over-budget month is reported as exceeded
- **Given** a month with `totals.expenses = 190000` and `totalBudget = 170000`
- **When** the monthly note is generated
- **Then** the inputs carry `overBudget = true` and a negative `remainingBudget`, and the note may report the budget as exceeded

### Requirement: Graceful refusal instead of hallucination
When the inputs are insufficient or inconsistent to produce an accurate report — for example no transactions and no budget for the month, or required figures missing — the generated `note` MUST plainly state that an accurate report cannot be produced yet (a short, honest message), and MUST NOT invent transactions, numbers, comparisons, or merchants. This is distinct from the `failed` status used for AI/gateway errors: the run still succeeds with `status: "ready"` and an honest note.

#### Scenario: Brand-new month with no data
- **Given** a month with no transactions and no budget configured
- **When** the monthly note is generated
- **Then** the note states there is not enough data to produce an accurate report for the month yet, and contains no fabricated figures or budget verdict

#### Scenario: Inconsistent or missing figures
- **Given** the budget snapshot is present but a required figure cannot be reconciled
- **When** the note is generated
- **Then** the note says it cannot produce an accurate budget read for the month rather than guessing a comparison

## MODIFIED Requirements

### Requirement: Aggregation window is the calendar month
`aggregateMonthlyContext` MUST compute `totals` from transactions whose `transactionDate` falls within `[first day of month 00:00, first day of next month 00:00)` in the tenant's timezone, and MUST collect daily summaries from `TransactionAnalysis` rows whose `analysisDate` falls within that same window, ordered oldest-first. `budgetSnapshot` MUST be `null` (not omitted) when no budget exists for the month, with the workflow still proceeding. When a budget exists, `budgetSnapshot.totalSpent` MUST equal the month's actual expenses (`totals.expenses`) — NOT the possibly-stale stored `Budget.totalSpent` — so `percentUsed` and the remaining/over-budget verdict are internally consistent with the totals the model is shown. `daysRemainingInPeriod` keeps the same semantics as the daily analysis. `priorMonthNote` MUST be the immediately preceding month's `note` for this user, or `null` when none exists.

#### Scenario: Only the target month is aggregated
- **Given** today is 2026-05-20 and a transaction has `transactionDate: 2026-04-30`
- **When** aggregation runs for `(2026, 5)`
- **Then** the April transaction is excluded from `totals` and the April daily summaries are excluded from the daily-summary list

#### Scenario: Snapshot spend matches month expenses
- **Given** the month's `totals.expenses` is `83118.63` and a budget exists with `totalBudget: 170000`
- **When** aggregation builds `budgetSnapshot`
- **Then** `budgetSnapshot.totalSpent` is `83118.63` and `percentUsed` is computed from that value, regardless of the stored `Budget.totalSpent`

#### Scenario: First-ever month has no prior context
- **Given** a tenant whose first month is being analysed
- **When** aggregation runs
- **Then** `priorMonthNote` is `null` and the prompt renders that block as empty
