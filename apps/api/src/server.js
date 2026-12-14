import { getEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase, supportsTransactions } from './config/database.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function start() {
  const config = getEnv();

  await connectDatabase(config.MONGODB_URI, {
    serverSelectionTimeoutMS: config.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
  });

  if (!(await supportsTransactions())) {
    logger.warn(
      'MongoDB is not a replica set: multi-document transactions are unavailable. ' +
        'Order creation (Phase 3) requires a replica set — see docs/database.md.',
    );
  }

  const app = createApp(config);
  const server = app.listen(config.PORT, () => {
    logger.info('SAVDOX API listening', { port: config.PORT, env: config.NODE_ENV });
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down', { signal });
    const forceExit = setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();
    server.close(async () => {
      await disconnectDatabase().catch((error) => logger.error('Error closing MongoDB', { message: error.message }));
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
});

start().catch((error) => {
  logger.error('Failed to start SAVDOX API', { message: error.message });
  process.exit(1);
});
