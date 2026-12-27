import { ScheduleNotFoundError, type Client } from '@temporalio/client';
import { TASK_QUEUES } from '../../../temporal-workflows/src/shared/constants';
import { walletSettings } from '../../../temporal-workflows/src/shared/wallet-settings';
import { getTemporalClient } from '../config/temporal-client';
import { logger } from '../utils/logger';

/**
 * A tenant's two nightly analyses, on the tenant's own clock. The monthly note comes
 * ten minutes after the daily analysis, whose summary it reads.
 *
 * The arguments never carry a date: the workflows decide it when they run, or every
 * run would analyse the day the schedule was created.
 */
const NIGHTLY = [
  { name: 'daily-analysis', workflowType: 'dailyTransactionAnalysisWorkflow', cron: '0 4 * * *' },
  { name: 'monthly-note', workflowType: 'monthlyFinancialNoteWorkflow', cron: '10 4 * * *' },
] as const;

/** Creates the tenant's schedules, or corrects those with another timezone or arguments. */
export async function ensureAnalysisSchedules(userId: string, client?: Client): Promise<void> {
  const { timezone } = await walletSettings(userId);
  const { schedule } = client ?? (await getTemporalClient());
  for (const { name, workflowType, cron } of NIGHTLY) {
    const scheduleId = `${name}-${userId}`;
    const spec = { cronExpressions: [cron], timezone };
    const action = {
      type: 'startWorkflow' as const,
      workflowType,
      workflowId: `${name}-wf-${userId}`,
      taskQueue: TASK_QUEUES.PIPELINE,
      args: [{ userId }],
    };
    const handle = schedule.getHandle(scheduleId);
    try {
      const current = await handle.describe();
      const isCurrent =
        (current.spec.timezone || 'UTC') === timezone &&
        JSON.stringify(current.action.args) === JSON.stringify(action.args);
      if (isCurrent) continue;
      // `previous` keeps what an operator set, such as a pause.
      await handle.update((previous) => ({ ...previous, spec, action }));
      logger.info('Updated an analysis schedule', { scheduleId, timezone });
    } catch (error) {
      if (!(error instanceof ScheduleNotFoundError)) throw error;
      await schedule.create({ scheduleId, spec, action });
      logger.info('Created an analysis schedule', { scheduleId, timezone });
    }
  }
}

/** The same without waiting: a failure is logged and never reaches the caller. */
export function syncAnalysisSchedules(userId: string): void {
  ensureAnalysisSchedules(userId).catch((error: Error) => {
    logger.warn('Could not register the analysis schedules', { userId, error: error.message });
  });
}
