/**
 * Configures the Telegram bot. Run explicitly; the API never changes bot
 * settings on its own.
 *
 *   npm run bot:setup -- info
 *   npm run bot:setup -- commands            # /start /orders /seller /help (uz default + ru)
 *   npm run bot:setup -- menu                # chat menu button opening MINI_APP_URL
 *   npm run bot:setup -- webhook --url https://api.example.com/api/v1/telegram/webhook
 *   npm run bot:setup -- delete-webhook      # needed before BOT_MODE=polling
 *
 * Reads TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, MINI_APP_URL, TELEGRAM_API_ROOT from apps/api/.env.
 * Never prints the token or the webhook secret.
 */
import { parseArgs } from 'node:util';
import { Telegram } from 'telegraf';
import { getEnv } from '../src/config/env.js';
import { BOT_COMMANDS, createTelegramOptions } from '../src/modules/telegram/bot.js';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { url: { type: 'string' }, 'drop-pending': { type: 'boolean', default: false } },
});
const action = positionals[0] ?? 'info';
const config = getEnv();
const telegram = new Telegram(config.TELEGRAM_BOT_TOKEN, createTelegramOptions(config));

function fail(message) {
  console.error(message);
  process.exit(1);
}

switch (action) {
  case 'info': {
    const me = await telegram.getMe();
    const hook = await telegram.getWebhookInfo();
    console.log(JSON.stringify({ bot: `@${me.username}`, webhook: { url: hook.url || null, pending: hook.pending_update_count, lastError: hook.last_error_message ?? null } }, null, 2));
    break;
  }
  case 'commands':
    await telegram.setMyCommands(BOT_COMMANDS.uz);
    await telegram.setMyCommands(BOT_COMMANDS.ru, { language_code: 'ru' });
    console.log('Bot commands set (uz default, ru).');
    break;
  case 'menu':
    if (!config.MINI_APP_URL) fail('MINI_APP_URL is not set.');
    await telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: 'SAVDOX', web_app: { url: config.MINI_APP_URL } } });
    console.log(`Menu button now opens ${config.MINI_APP_URL}`);
    break;
  case 'webhook': {
    if (!values.url?.startsWith('https://')) fail('--url must be the public https:// URL of /api/v1/telegram/webhook');
    if (!config.TELEGRAM_WEBHOOK_SECRET) fail('TELEGRAM_WEBHOOK_SECRET is not set.');
    await telegram.setWebhook(values.url, {
      secret_token: config.TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: values['drop-pending'],
    });
    console.log(`Webhook set to ${values.url}. Run the API with BOT_MODE=webhook.`);
    break;
  }
  case 'delete-webhook':
    await telegram.deleteWebhook({ drop_pending_updates: values['drop-pending'] });
    console.log('Webhook deleted. The bot can now use BOT_MODE=polling.');
    break;
  default:
    fail(`Unknown action "${action}". Use: info | commands | menu | webhook --url <https url> | delete-webhook`);
}
