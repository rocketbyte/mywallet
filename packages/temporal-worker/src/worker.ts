// Must be the first import: it supports the decorators.
import 'reflect-metadata';

import { Client } from '@temporalio/client';
import { createWorkflowStarterActivities } from '../../temporal-workflows/src/activities/workflow/workflow-starter.activities';
import { createActivities } from '../../temporal-workflows/src/infrastructure/temporal/activities.index';
import { GMAIL_SYNC_TASK_QUEUE } from '../../temporal-workflows/src/shared/constants';
import { config } from './config/environment';
import { container } from './container';
import { runWorkers } from './run-workers';

void runWorkers('Email worker', (connection) => {
  const client = new Client({ connection, namespace: config.temporal.namespace });
  const activities = {
    ...createActivities(container()),
    ...createWorkflowStarterActivities(client),
  };
  return [
    {
      taskQueue: config.temporal.taskQueue,
      activities,
      maxConcurrentActivityTaskExecutions: 5,
      maxConcurrentWorkflowTaskExecutions: 10,
    },
    {
      taskQueue: GMAIL_SYNC_TASK_QUEUE,
      activities,
      maxConcurrentActivityTaskExecutions: 10,
      maxConcurrentWorkflowTaskExecutions: 20,
    },
  ];
});
