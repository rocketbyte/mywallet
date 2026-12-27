import { NativeConnection, Worker, WorkerOptions } from '@temporalio/worker';
import mongoose from 'mongoose';
import { checkConfig, config } from './config/environment';
import { logger } from './utils/logger';

const workflowsPath = require.resolve('../../temporal-workflows/src/workflows');

/**
 * Connects, runs one worker per task queue, and disconnects once they have finished.
 * Temporal's runtime shuts the workers down on SIGINT and SIGTERM; `run` returns only
 * when the activities in progress are done, so the database is closed after them.
 */
export async function runWorkers(
  name: string,
  createOptions: (connection: NativeConnection) => WorkerOptions[],
): Promise<void> {
  try {
    checkConfig();
    await mongoose.connect(config.mongodb.uri);
    const connection = await NativeConnection.connect({ address: config.temporal.address });
    logger.info(`${name} connected`, config.temporal);

    try {
      const workers = await Promise.all(
        createOptions(connection).map((options) =>
          Worker.create({ connection, namespace: config.temporal.namespace, workflowsPath, ...options }),
        ),
      );
      logger.info(`${name} polling`, { taskQueues: workers.map((worker) => worker.options.taskQueue) });
      await Promise.all(workers.map((worker) => worker.run()));
    } finally {
      await connection.close();
      await mongoose.disconnect();
    }
    logger.info(`${name} stopped`);
    process.exit(0);
  } catch (error) {
    logger.error(`${name} failed`, { error: error instanceof Error ? error.stack : String(error) });
    process.exit(1);
  }
}
