import { ScheduleNotFoundError, ScheduleOverlapPolicy } from '@temporalio/client';
import { getTemporalClient } from '../config/temporal-client';
import { TASK_QUEUES, RECURRING_CONFIG } from '../../../temporal-workflows/src/shared/constants';
import { defaultTimezone } from '../../../temporal-workflows/src/shared/wallet-settings';
import { logger } from '../utils/logger';

/**
 * Creates or updates the one daily recurring-transactions schedule of the system. Its
 * fixed id makes repeating this safe, as every deploy does. A failure is thrown, so
 * the deploy reports it.
 */
export async function ensureRecurringSchedule(): Promise<void> {
  const timezone = defaultTimezone();
  const scheduleId = RECURRING_CONFIG.SCHEDULE_ID;
  const spec = { cronExpressions: [RECURRING_CONFIG.CRON], timezone };
  const policies = { overlap: ScheduleOverlapPolicy.SKIP };
  const action = {
    type: 'startWorkflow' as const,
    workflowType: RECURRING_CONFIG.WORKFLOW_TYPE,
    workflowId: scheduleId,
    taskQueue: TASK_QUEUES.RECURRING,
    args: [{ timezone }],
  };

  const { schedule } = await getTemporalClient();
  try {
    await schedule.getHandle(scheduleId).update((previous) => ({ ...previous, action, spec, policies }));
    logger.info('Updated the recurring-transactions schedule', { scheduleId, timezone });
  } catch (error) {
    if (!(error instanceof ScheduleNotFoundError)) throw error;
    await schedule.create({ scheduleId, spec, action, policies });
    logger.info('Created the recurring-transactions schedule', { scheduleId, timezone });
  }
}
