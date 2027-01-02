# Tasks — tighten-transaction-dedup-window (mywallet)

## Implementation
- [x] `shared/constants.ts`: replace `DUPLICATE_LOOKBACK_HOURS = 48` with `DUPLICATE_LOOKBACK_MINUTES = 30`; update the comment.
- [x] `application/interfaces/repositories/transaction-repository.interface.ts`: rename `windowHours` → `windowMinutes` on `RecentDuplicateCriteria`; update the `findRecentDuplicate` doc.
- [x] `shared/recent-duplicate.ts` (new): extract `recentDuplicateWindow` (pure ±min window, ISO-string tolerant) and `buildRecentDuplicateMongoFilter` (the match key) into a decorator-free helper — single source of truth so the two repos can't drift and the logic is unit-testable under `tsx --test`.
- [x] `infrastructure/persistence/mongodb/repositories/transaction.repository.ts`: use `buildRecentDuplicateMongoFilter`.
- [x] `infrastructure/persistence/prisma/repositories/transaction.repository.ts`: use `recentDuplicateWindow` for the window.
- [x] `infrastructure/temporal/activities/pipeline.activities.ts`: import `DUPLICATE_LOOKBACK_MINUTES`; pass `windowMinutes`. Match key (amount/currency/type) and `duplicateReason: 'recent-same-amount'` unchanged.

## Build
- [x] Rebuild `temporal-workflows` (composite, exit 0) and typecheck `backend-apis` (exit 0).

## Tests
- [x] `mongodb/repositories/__tests__/transaction.repository.dedup.test.ts` (10 cases, mongodb-memory-server): window math (symmetric ±30 min, ISO-string coercion); real Mongo filter match within window; null beyond ±30 min; null on opposite `transactionType`; null on differing amount; tenant isolation; merchant-agnostic match.
- [x] `activities/__tests__/pipeline.store-dedup.test.ts` (6 cases): exercises the real `storeTransaction` activity over in-memory Mongo via a faithful repo fake (findRecentDuplicate delegates to the shared filter). Asserts: ±30-min re-notification skipped with `recent-same-amount` and no second row; `same-email` idempotency; genuine insert persists; merchant-agnostic dup; >30-min same-amount persists; opposite-direction refund persists. Pattern follows `createPipelineActivities(buildContainer())` with `useValue` fakes + patched `Context` (no DI-decorated classes imported). Full suite: 119/119 pass.

## Cross-repo handoff
- [ ] None — backend-only. `mintly-app` link is recorded as not-impacted; archive this change independently once verified.
