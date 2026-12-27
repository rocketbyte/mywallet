import type { Server } from 'http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { createAuthVerifier } from './auth';
import { assertProductionSettings, config } from './config/environment';
import { closeTemporalClient } from './config/temporal-client';
import { stopServer } from './shutdown';
import { describeError, logger } from './utils/logger';
import { Budget } from '../../temporal-workflows/src/models';
import { assertEncryptionKeys } from '../../temporal-workflows/src/infrastructure/security/credential-cipher';

async function start(): Promise<Server> {
  assertProductionSettings();
  assertEncryptionKeys();
  if (!config.mongodbUri) throw new Error('MONGODB_URI is not defined');

  const app = createApp({ verifier: createAuthVerifier() });
  await mongoose.connect(config.mongodbUri);
  await Budget.syncIndexes();
  return app.listen(config.port, () => {
    logger.info('API listening', {
      port: config.port,
      environment: config.nodeEnv,
      temporal: config.temporal.address,
    });
  });
}

start().then(
  (server) => {
    const stop = async (signal: string) => {
      logger.info('Stopping the API', { signal });
      try {
        await stopServer(server);
        await Promise.all([closeTemporalClient(), mongoose.disconnect()]);
        process.exit(0);
      } catch (error) {
        logger.error('The API did not stop cleanly', { error: describeError(error) });
        process.exit(1);
      }
    };
    process.once('SIGINT', (signal) => void stop(signal));
    process.once('SIGTERM', (signal) => void stop(signal));
  },
  (error) => {
    logger.error('The API did not start', { error: describeError(error) });
    process.exit(1);
  },
);
