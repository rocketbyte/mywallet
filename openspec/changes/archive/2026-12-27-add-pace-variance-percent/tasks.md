# Tasks — add-pace-variance-percent

## Backend (transactions-api)
- [x] `SpendingPaceDTO`: add `variancePct: number | null`.
- [x] `computeSpendingPace`: compute the signed rounded variance vs `expectedDailyAverage`; `null` when expected is 0.
- [x] Pace OpenAPI JSDoc: document `variancePct`.

## Frontend (dashboard)
- [x] `SpendingPace` type: add `variancePct: number | null`.
- [x] `use-dashboard-data`: expose `paceVariancePct`.
- [x] `MobileDashboard`: show a signed `+N%`/`−N%`/`0%` tag in the card header under "Nd left", coloured like the daily-average value; hidden when null.

## Tests
- [x] `computeSpendingPace`: +/- variance and null-when-no-budget.

## Cross-repo handoff
- [ ] Backend deploy before mintly-app side archived.
- [ ] Archive both change folders the same day.
