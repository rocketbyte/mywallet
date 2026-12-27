/**
 * Recurring Transactions Workflows
 *
 * A single global Temporal Schedule (daily, cron `0 0 * * *`) starts the
 * dispatcher. It passes calendar days, which each tenant's activity reads in that
 * tenant's own timezone. Each day it copies the previous month's recurrent transactions
 * whose day-of-month matches today (on the month's last day, later source days
 * 29/30/31 collapse onto it). It fans out one fire-and-forget child workflow per
 * tenant, paging over tenants and bounding its own history with continueAsNew.
 * Each child copies the matched rows through an idempotent activity. See the
 * change's `design.md` for the full rationale.
 */
import {
  proxyActivities,
  startChild,
  continueAsNew,
  workflowInfo,
  ParentClosePolicy,
  log,
} from '@temporalio/workflow';

import type { RecurringActivities } from '../infrastructure/temporal/activities/recurring.activities';
import {
  TASK_QUEUES,
  RECURRING_CONFIG,
  RECURRING_ACTIVITY_TIMEOUTS,
  RECURRING_RETRY_POLICY,
} from '../shared/constants';
import { dayOf, type Day } from '../shared/calendar';
import {
  inCalendarDays,
  recurringSourceDays,
  type OlderUserRecurringInput,
  type UserRecurringInput,
} from '../shared/recurring';

const { listUsersWithRecurringTransactions } = proxyActivities<RecurringActivities>({
  startToCloseTimeout: RECURRING_ACTIVITY_TIMEOUTS.LIST_USERS,
  retry: RECURRING_RETRY_POLICY,
});

const { copyRecurringTransactionsForUserPage } = proxyActivities<RecurringActivities>({
  startToCloseTimeout: RECURRING_ACTIVITY_TIMEOUTS.COPY_PAGE,
  retry: RECURRING_RETRY_POLICY,
});

export interface MonthlyRecurringWorkflowInput {
  /** The timezone of the schedule: it decides which day this run is for. */
  timezone?: string;
  /** The day of the run, carried across continueAsNew iterations. */
  targetDay?: Day;
  /** Dispatcher cursor across continueAsNew iterations. */
  userCursor?: string | null;
}

/**
 * Daily dispatcher: for today's matched previous-month day, pages over tenants
 * with a recurrent row on that day and starts one abandoned child per tenant,
 * then continueAsNew with the next cursor so its history never grows with the
 * tenant count. A no-op on days with no corresponding previous-month day.
 */
export async function monthlyRecurringTransactionsWorkflow(
  input: MonthlyRecurringWorkflowInput = {},
): Promise<void> {
  // Date is deterministic inside the Temporal workflow sandbox.
  const targetDay = isDay(input.targetDay) ? input.targetDay : dayOf(new Date(), input.timezone ?? 'UTC');
  const sourceDays = recurringSourceDays(targetDay);
  if (!sourceDays) {
    log.info('Recurring dispatcher: no source day to copy today');
    return;
  }
  const cursor = input.userCursor ?? null;

  const { userIds, nextCursor } = await listUsersWithRecurringTransactions({
    sourceDays,
    afterUserId: cursor,
    limit: RECURRING_CONFIG.USER_PAGE_SIZE,
  });

  log.info('Recurring dispatcher page', {
    targetDay,
    cursor,
    users: userIds.length,
  });

  for (const userId of userIds) {
    try {
      // Deterministic per-day child id → a duplicate fire / replay does not
      // double-start this tenant's run, while different days each get their own.
      await startChild(userMonthlyRecurringTransactionsWorkflow, {
        workflowId: `recurring-user-${userId}-${targetDay}`,
        taskQueue: TASK_QUEUES.RECURRING,
        parentClosePolicy: ParentClosePolicy.ABANDON,
        args: [{ userId, targetDay, sourceDays }],
      });
    } catch (err) {
      // Already-started for this tenant+month is the idempotent happy path.
      if (!String((err as Error | undefined)?.name ?? err).includes('AlreadyStarted')) throw err;
    }
  }

  if (!nextCursor) {
    log.info('Recurring dispatcher complete', { targetDay });
    return;
  }

  // Bound history: hand the cursor to a fresh execution.
  await continueAsNew<typeof monthlyRecurringTransactionsWorkflow>({ targetDay, userCursor: nextCursor });
}

/**
 * Per-tenant child: pages over the user's previous-month recurrent rows, copying
 * each page idempotently. continueAsNew guards against an unusually large series.
 */
export async function userMonthlyRecurringTransactionsWorkflow(
  request: UserRecurringInput | OlderUserRecurringInput,
  afterId: string | null = null,
): Promise<void> {
  const input = 'sourceDays' in request ? request : inCalendarDays(request);
  let cursor = afterId;

  while (true) {
    const res = await copyRecurringTransactionsForUserPage({
      userId: input.userId,
      targetDay: input.targetDay,
      sourceDays: input.sourceDays,
      afterId: cursor,
      limit: RECURRING_CONFIG.ROW_PAGE_SIZE,
    });

    cursor = res.nextCursor;
    if (!cursor) return;

    // A pathologically large per-user series: reset history and continue.
    if (workflowInfo().historyLength >= RECURRING_CONFIG.CONTINUE_AS_NEW_HISTORY_LENGTH) {
      await continueAsNew<typeof userMonthlyRecurringTransactionsWorkflow>(input, cursor);
    }
  }
}

/** An older version of this workflow carried a day of the month in the same field. */
function isDay(value: unknown): value is Day {
  return typeof value === 'string';
}
