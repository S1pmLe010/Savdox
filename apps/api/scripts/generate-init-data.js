/**
 * DEVELOPMENT ONLY: generates signed Telegram initData for local API testing
 * (Postman, curl) without opening the Mini App inside Telegram.
 *
 * It signs with TELEGRAM_BOT_TOKEN from apps/api/.env, so the result is only
 * accepted by a server configured with the same token. Never run this against
 * a production token you share with others.
 *
 * Usage: npm run initdata -- [--id 123456] [--first-name Ali] [--username ali] [--language-code ru]
 */
import { parseArgs } from 'node:util';
import { computeInitDataHash } from '../src/modules/auth/telegram-init-data.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to generate initData when NODE_ENV=production.');
  process.exit(1);
}

const botToken = process.env.TELEGRAM_BOT_TOKEN;
if (!botToken) {
  console.error('TELEGRAM_BOT_TOKEN is not set (create apps/api/.env from .env.example).');
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    id: { type: 'string', default: '100000001' },
    'first-name': { type: 'string', default: 'Dev' },
    'last-name': { type: 'string' },
    username: { type: 'string', default: 'savdox_dev' },
    'language-code': { type: 'string', default: 'uz' },
  },
});

const user = {
  id: Number(values.id),
  first_name: values['first-name'],
  ...(values['last-name'] && { last_name: values['last-name'] }),
  ...(values.username && { username: values.username }),
  language_code: values['language-code'],
};
if (!Number.isSafeInteger(user.id) || user.id <= 0) {
  console.error('--id must be a positive integer');
  process.exit(1);
}

const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(user) });
params.set('hash', computeInitDataHash(params, botToken));
console.log(params.toString());
