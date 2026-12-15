import { BOT_COMMANDS } from './bot.js';

export const WEBHOOK_PATH = '/api/v1/telegram/webhook';
export const ALLOWED_UPDATES = ['message', 'callback_query'];

export const webhookUrlFor = (publicBaseUrl) => `${publicBaseUrl.replace(/\/+$/, '')}${WEBHOOK_PATH}`;

export async function setCommands(telegram) {
  await telegram.setMyCommands(BOT_COMMANDS.uz);
  await telegram.setMyCommands(BOT_COMMANDS.ru, { language_code: 'ru' });
}

export async function setMenuButton(telegram, miniAppUrl) {
  await telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: 'SAVDOX', web_app: { url: miniAppUrl } } });
}

export async function setWebhook(telegram, { url, secret, dropPending = false }) {
  await telegram.setWebhook(url, { secret_token: secret, allowed_updates: ALLOWED_UPDATES, drop_pending_updates: dropPending });
}

/**
 * BOT_AUTO_SETUP: registers webhook, commands and menu button on startup.
 * Idempotent (Telegram just overwrites). Failures are logged, never fatal:
 * the API keeps serving the Mini App even if Telegram is unreachable.
 */
export async function autoSetupBot(telegram, config, logger) {
  const url = webhookUrlFor(config.PUBLIC_BASE_URL);
  const steps = [
    ['webhook', () => setWebhook(telegram, { url, secret: config.TELEGRAM_WEBHOOK_SECRET })],
    ['commands', () => setCommands(telegram)],
    ...(config.MINI_APP_URL ? [['menu button', () => setMenuButton(telegram, config.MINI_APP_URL)]] : []),
  ];
  for (const [name, run] of steps) {
    try {
      await run();
      logger.info(`Bot auto-setup: ${name} ok`, name === 'webhook' ? { url } : undefined);
    } catch (error) {
      logger.error(`Bot auto-setup: ${name} failed`, { message: error.message });
    }
  }
}
