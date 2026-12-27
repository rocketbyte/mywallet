import { createRecurringActivities } from '../../temporal-workflows/src/infrastructure/temporal/activities/recurring.activities';
import { TASK_QUEUES } from '../../temporal-workflows/src/shared/constants';
import { runWorkers } from './run-workers';

/** The monthly recurring-transactions job: database writes only, so many run at once. */
void runWorkers('Recurring worker', () => [
  {
    taskQueue: TASK_QUEUES.RECURRING,
    activities: createRecurringActivities(),
    maxConcurrentActivityTaskExecutions: 50,
    maxConcurrentWorkflowTaskExecutions: 20,
  },
]);
