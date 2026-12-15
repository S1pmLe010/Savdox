import { computeInitDataHash } from '../../src/modules/auth/telegram-init-data.js';

/** A syntactically valid, fake bot token used only in tests. */
export const TEST_BOT_TOKEN = '1234567890:TEST_ONLY_fake_token_abcdefghijklmnopqrstu';

export const TEST_TELEGRAM_USER = Object.freeze({
  id: 279058397,
  first_name: 'Test',
  last_name: 'User',
  username: 'test_user',
  language_code: 'uz',
  allows_write_to_pm: true,
});

/**
 * Builds signed initData the same way Telegram does, for test fixtures.
 * @param {{ botToken?: string, user?: object, authDate?: number, extra?: Record<string,string> }} [options]
 */
export function buildSignedInitData({
  botToken = TEST_BOT_TOKEN,
  user = TEST_TELEGRAM_USER,
  authDate = Math.floor(Date.now() / 1000),
  extra = { query_id: 'AAHdF6IQAAAAAN0XohDhrOrc' },
} = {}) {
  const params = new URLSearchParams({ ...extra, auth_date: String(authDate), user: JSON.stringify(user) });
  params.set('hash', computeInitDataHash(params, botToken));
  return params.toString();
}

export function buildTestConfig(overrides = {}) {
  return {
    NODE_ENV: 'test',
    PORT: 0,
    MONGODB_URI: 'mongodb://127.0.0.1:27017/savdox_test',
    MONGODB_SERVER_SELECTION_TIMEOUT_MS: 2000,
    TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
    TELEGRAM_AUTH_MAX_AGE_SECONDS: 3600,
    CORS_ORIGINS: [],
    TRUST_PROXY: false,
    JSON_BODY_LIMIT: '100kb',
    ADMIN_TELEGRAM_IDS: [],
    MAX_STORES_PER_OWNER: 3,
    STORAGE_DRIVER: 'local',
    LOCAL_UPLOAD_DIR: 'uploads-test',
    PUBLIC_BASE_URL: 'http://localhost:4000',
    UPLOAD_MAX_BYTES: 1024 * 1024,
    RATE_LIMIT_ENABLED: false,
    BOT_MODE: 'off',
    TELEGRAM_API_ROOT: 'https://api.telegram.org',
    MINI_APP_URL: 'https://app.savdox.test',
    NOTIFICATIONS_ENABLED: false,
    NOTIFICATION_POLL_INTERVAL_MS: 2000,
    NOTIFICATION_MAX_AGE_SECONDS: 86_400,
    ...overrides,
  };
}
