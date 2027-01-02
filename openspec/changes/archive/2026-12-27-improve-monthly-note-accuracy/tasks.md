# Tasks — improve-monthly-note-accuracy

## Implementation
- [x] `aggregateMonthlyContext`: set `budgetSnapshot.totalSpent` to the month's live expenses (`totals.expenses`) and compute `percentUsed` from that, instead of reading the stale stored `Budget.totalSpent`.
- [x] `analyzeMonthlyContext`: derive the deterministic budget verdict (`remainingBudget`, `percentUsed`, `overBudget`, a `status` label, and a `hasBudget` flag) and render them as explicit prompt variables so the model never computes the comparison.
- [x] Rewrite the seeded `analyze_month` prompt in `scripts/seed-pipeline-steps.ts`: professional financial-analyst persona; use only provided figures; never assert "exceeded" unless `overBudget` is true; graceful "can't produce an accurate report" fallback; keep strict JSON `{ note }` and length bounds.
- [x] Update the `analyze_month` `userPromptTemplate` to surface the verdict fields (`budget_total`, `budget_spent`, `budget_remaining`, `budget_percent_used`, `over_budget`, `has_budget`, `has_data`) alongside the existing totals.
- [x] Document that an existing deployment must apply the new prompt via `PUT /api/pipeline/steps/analyze_month` (or re-seed) — the seed script skips existing steps. (See proposal + this file.)

## Tests
- [x] `aggregateMonthlyContext`: with month expenses `900` and `totalBudget = 1500`, `budgetSnapshot.totalSpent` is `900` and `percentUsed` is `60`, independent of stored `Budget.totalSpent` (= 0).
- [x] `analyzeMonthlyContext`: the rendered prompt contains `over_budget=false`, `remaining=86881.37`, `status=under_budget` for expenses `83118.63` vs budget `170000`.
- [ ] (Optional) over-budget case (expenses 190000 vs 170000) renders `over_budget=true` and a negative remaining — covered by the same code path; add if desired.

## Notes
- Pre-existing (out of scope): `MONTHLY_NOTE_MAX_CHARS = 480` while the entity spec and one unit test say `320`. A unit test (`truncates an oversized note … capped at 320`) fails on the committed code independently of this change; not addressed here.

## Cross-repo handoff
- [ ] Ensure the sibling change is deployable (or feature-flagged) before merging this side.
- [ ] Archive both change folders the same day.
