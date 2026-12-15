import { getEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase, supportsTransactions } from './config/database.js';
import { Telegram } from 'telegraf';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';
import { createBot, createTelegramOptions } from './modules/telegram/bot.js';
import { autoSetupBot } from './modules/telegram/setup.js';
import { createNotificationWorker } from './modules/notifications/notification.worker.js';
import { onNotificationsQueued } from './modules/notifications/notification.service.js';
import { Notification } from './modules/notifications/notification.model.js';
import { seedCategories } from '../scripts/seed-categories.js';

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

  // Create the outbox collection + indexes up front: implicit collection
  // creation inside the first order transaction could otherwise conflict.
  await Notification.init();

  if (config.SEED_CATEGORIES_ON_START) {
    logger.info('Default categories ensured', { created: await seedCategories() });
  }

  const bot = config.BOT_MODE === 'off' ? null : createBot({ config, logger });

  let worker = null;
  if (config.NOTIFICATIONS_ENABLED) {
    worker = createNotificationWorker({
      telegram: bot?.telegram ?? new Telegram(config.TELEGRAM_BOT_TOKEN, createTelegramOptions(config)),
      miniAppUrl: config.MINI_APP_URL,
      maxAgeSeconds: config.NOTIFICATION_MAX_AGE_SECONDS,
      pollIntervalMs: config.NOTIFICATION_POLL_INTERVAL_MS,
      logger,
    });
    onNotificationsQueued(() => worker.wake());
    worker.start();
    logger.info('Notification worker started');
  } else {
    logger.info('Notification delivery disabled (NOTIFICATIONS_ENABLED=false); notifications are only queued');
  }

  if (bot && config.BOT_MODE === 'polling') {
    // Long polling: run it in ONE process only (Telegram allows a single getUpdates consumer).
    bot
      .launch({ allowedUpdates: ['message', 'callback_query'] })
      .catch((error) => logger.error('Bot polling stopped', { message: error.message }));
    logger.info('Telegram bot started (long polling)');
  } else if (bot) {
    logger.info('Telegram bot ready (webhook at /api/v1/telegram/webhook)');
    if (config.BOT_AUTO_SETUP) autoSetupBot(bot.telegram, config, logger);
  }

  const app = createApp(config, { bot });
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
    if (bot && config.BOT_MODE === 'polling') bot.stop(signal);
    server.close(async () => {
      await worker?.stop();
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
