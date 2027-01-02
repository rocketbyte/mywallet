# Tasks — lockable-budget (producer / mywallet)

## Implementation
- [x] Add `locked` to the Budget model (default false) and `BudgetInterface`.
- [x] Add `locked` to `BudgetDTO` and `UpsertBudgetInput`.
- [x] Service: return `locked` in `buildDTO`; set it on `upsert` (when provided) and `update`.
- [x] Document `locked` in the POST `/budgets` OpenAPI body.

## Tests
- [ ] API test: upsert with `locked: true` reads back `locked: true`.
- [ ] API test: a row without `locked` reads back `false`.
- [ ] API test: toggling `locked` leaves totals/balance unchanged.

## Cross-repo handoff
- [ ] Producer deploy MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
