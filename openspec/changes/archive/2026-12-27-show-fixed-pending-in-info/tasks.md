# Tasks — show-fixed-pending-in-info

## Backend (transactions-api)
- [x] `computeSpendingPace`: compute `reservedForFixed` unconditionally (drop the budget gate); always a number (0 when none).
- [x] DTO doc + pace OpenAPI: note `reservedForFixed` is budget-independent.

## Frontend (dashboard)
- [x] Fixed stat info-sheet footer: show `reservedForFixed` ("$X still due in fixed bills this month"), emphasised; "all paid" note when 0; omitted while loading.

## Tests
- [x] `computeSpendingPace`: `reservedForFixed` returned without a budget; 0 when nothing pending.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
