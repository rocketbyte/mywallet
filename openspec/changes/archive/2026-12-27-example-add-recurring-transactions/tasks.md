# Tasks — add-recurring-transactions

## Backend
- [ ] Add `recurringGroupId: string | null` to `Transaction` mongo schema and Prisma model.
- [ ] Implement `linkRecurringGroup` activity (merchant + ±15% amount + matching day-of-month within 90 days → group).
- [ ] Wire activity into `transactionPipelineWorkflow` after `storeTransaction`; on duplicate, skip.
- [ ] Add `GET /api/transactions/recurring` returning `{ groups: [{ id, merchant, cadence, lastSeen, nextExpected, transactions: [...] }] }`.
- [ ] Add `@openapi` JSDoc for the new route.
- [ ] Update `transactions-api` and `transaction-pipeline` spec deltas to reality before archive.

## Tests
- [ ] Unit: grouping logic — exact match, ±15% amount, day-of-month tolerance.
- [ ] Activity test: idempotent on replay.
- [ ] Integration: end-to-end pipeline run assigns group id.

## Docs / config
- [ ] No env changes.
- [ ] Bump OpenAPI version comment in `swagger.ts`.

## Cross-repo handoff
- [ ] Confirm backend deployed (or behind feature flag) before merging the frontend change.
- [ ] Archive both change folders on the same day.
