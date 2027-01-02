# Tasks — add-monthly-recurring-transaction-copy

## Flag (transactions-api)
- [x] Model: add `isRecurrent: boolean` (default false) + index `{ isRecurrent, transactionDate, userId }`; add `recurring` to the `source` enum.
- [x] `shared/categories.ts`: add `recurring` to `TRANSACTION_SOURCES`.
- [x] DTO/types: `TransactionDTO.isRecurrent`, `CreateTransactionInput.isRecurrent`.
- [x] `TransactionService`: `toDTO` surfaces it; `create` sets it (default false); `update` honors it.
- [x] Controller: validate `isRecurrent` is boolean (400 otherwise); routes JSDoc for PATCH/POST.

## Generation job (recurring-transactions)
- [x] `shared/recurring.ts`: pure helpers — `yearMonthKey`, `lastDayOfMonth`, `targetDateInMonth` (day clamp), `recurringSourceWindow(today)` (day-matched previous-month slice with last-day collapse + null skip), `recurringDedupKey(sourceId, targetYYYYMM)`. Export from `shared/index.ts`.
- [x] `shared/constants.ts`: `TASK_QUEUES.RECURRING`, `RECURRING_*` (daily cron `0 0 * * *`, page sizes, continue-as-new threshold, retry policy).
- [x] Activities `recurring.activities.ts` (`createRecurringActivities`): `listUsersWithRecurringTransactions` (cursor page of userIds in a source window) and `copyRecurringTransactionsForUserPage` (idempotent upsert copies, returns next cursor + counts). Window-agnostic — they receive whatever date range the dispatcher computes.
- [x] Workflow `monthly-recurring-transactions.workflow.ts`: daily dispatcher resolves today's `recurringSourceWindow` (no-op when null), pages users → ABANDON child per user with a per-day workflowId → continueAsNew; child pages rows → copy activity. Export from workflows index.
- [x] Worker: `recurring-worker.ts` polling `recurring-queue` with high activity concurrency; `package.json` start/dev scripts; k8s deployment mirroring pipeline-worker.
- [x] `scripts/seed-recurring-schedule.ts`: register the global DAILY Schedule (cron `0 0 * * *`, overlap SKIP) → `monthlyRecurringTransactionsWorkflow` on `recurring-queue`; root npm script.
- [x] Canonical `RECURRING_CONFIG.SCHEDULE_ID`/`WORKFLOW_TYPE` so the standalone seed and the auto-seed share one fixed id (the no-duplicate guarantee).
- [x] Auto-seed on deploy: `backend-apis` `ensureRecurringSchedule` service (upsert, throws on real failure) + `dist/scripts/ensure-recurring-schedule.js` entry, run by a Helm `post-install,post-upgrade` hook Job (`recurring-schedule-seed-job.yaml`, `hook-delete-policy: before-hook-creation,hook-succeeded`).

## Tests
- [x] Unit (`shared/__tests__/recurring.test.ts`): `targetDateInMonth` clamps Jan 31 → Feb 28/29 (+ leap year), preserves time-of-day; `recurringDedupKey` stable; `lastDayOfMonth`; **`recurringSourceWindow`** — normal day, last-day collapse (28→31), null when prev month lacks the day, year boundary, 30-day-month collapse.
- [x] Activity (`recurring.activities.test.ts`, mongodb-memory-server): copy preserves attributes/flags + day-of-month; idempotent re-run (no duplicate); tenant-scoped; ignores non-recurrent / out-of-month rows; `_id` cursor pagination; `listUsersWithRecurringTransactions` distinct + paginated + excludes non-recurrent.
- [ ] Workflow-level (TestWorkflowEnvironment) for daily window resolution + parent pagination/continue-as-new — deferred; helper + activity coverage exercises the core logic.

## Cross-repo handoff
- [ ] Backend deploy (incl. new worker + schedule seed) MUST land before the mintly-app side is archived.
- [ ] Archive both change folders the same day once verified.
