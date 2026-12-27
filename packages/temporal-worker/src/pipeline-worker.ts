// Must be the first import: it supports the decorators.
import 'reflect-metadata';

import { createActivities } from '../../temporal-workflows/src/infrastructure/temporal/activities.index';
import { TASK_QUEUES } from '../../temporal-workflows/src/shared/constants';
import { container } from './container';
import { runWorkers } from './run-workers';

void runWorkers('Pipeline worker', () => [
  {
    taskQueue: TASK_QUEUES.PIPELINE,
    activities: createActivities(container()),
    // One AI call at a time, so the model provider is not flooded.
    maxConcurrentActivityTaskExecutions: 1,
    maxConcurrentWorkflowTaskExecutions: 2,
  },
]);
