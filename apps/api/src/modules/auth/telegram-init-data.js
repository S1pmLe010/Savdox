import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../utils/app-error.js';

/**
 * Telegram Mini App initData verification.
 *
 * Algorithm (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app):
 *   1. Parse initData as a URL query string.
 *   2. data_check_string = every field except `hash`, as "key=value",
 *      sorted alphabetically by key and joined with "\n".
 *   3. secret_key = HMAC_SHA256(key = "WebAppData", message = bot_token)
 *   4. expected  = hex(HMAC_SHA256(key = secret_key, message = data_check_string))
 *   5. expected must equal `hash` (constant-time comparison).
 *   6. auth_date must be recent (configurable max age) and not in the future.
 *
 * The user identity is ONLY taken from verified initData — never from a
 * client-supplied user id.
 */

export const MAX_INIT_DATA_LENGTH = 8192;
/** Tolerated clock skew for auth_date values slightly in the future. */
export const ALLOWED_CLOCK_SKEW_SECONDS = 60;

const HASH_PATTERN = /^[a-f0-9]{64}$/;

const telegramUserSchema = z.object({
  id: z.number().int().positive().refine(Number.isSafeInteger, 'id must be a safe integer'),
  first_name: z.string().min(1).max(256),
  last_name: z.string().max(256).optional(),
  username: z.string().max(64).optional(),
  language_code: z.string().max(35).optional(),
  is_premium: z.boolean().optional(),
  is_bot: z.boolean().optional(),
  allows_write_to_pm: z.boolean().optional(),
  photo_url: z.url().max(2048).optional(),
});

function invalid(message, code = 'INIT_DATA_INVALID') {
  return AppError.unauthorized(message, code);
}

/** Derives the HMAC secret key from the bot token. */
export function deriveSecretKey(botToken) {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

/** Builds the data-check-string from parsed params (excluding `hash`). */
export function buildDataCheckString(params) {
  return [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

/** Computes the expected hex hash for the given params and bot token. */
export function computeInitDataHash(params, botToken) {
  return createHmac('sha256', deriveSecretKey(botToken)).update(buildDataCheckString(params)).digest('hex');
}

/**
 * Verifies Telegram Mini App initData.
 *
 * @param {unknown} initData Raw `Telegram.WebApp.initData` string.
 * @param {{ botToken: string, maxAgeSeconds: number, now?: number }} options
 *        `now` is a millisecond timestamp (injectable for tests).
 * @returns {{ user: object, authDate: Date, expiresAt: Date, queryId?: string,
 *             startParam?: string, chatType?: string, chatInstance?: string }}
 * @throws {AppError} 401 with a specific code when verification fails.
 */
export function verifyTelegramInitData(initData, { botToken, maxAgeSeconds, now = Date.now() }) {
  if (!botToken) throw new Error('verifyTelegramInitData: botToken is required');
  if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) {
    throw new Error('verifyTelegramInitData: maxAgeSeconds must be a positive number');
  }

  if (typeof initData !== 'string' || initData.trim() === '') {
    throw invalid('Telegram init data is required', 'INIT_DATA_MISSING');
  }
  if (initData.length > MAX_INIT_DATA_LENGTH) {
    throw invalid('Telegram init data is too long');
  }

  const params = new URLSearchParams(initData);

  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) {
    throw invalid('Telegram init data contains duplicate fields');
  }

  const receivedHash = params.get('hash');
  if (!receivedHash || !HASH_PATTERN.test(receivedHash)) {
    throw invalid('Telegram init data hash is missing or malformed');
  }

  // 1. Signature — checked before any payload is trusted or parsed.
  const expectedHash = computeInitDataHash(params, botToken);
  const signatureValid = timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(receivedHash, 'hex'));
  if (!signatureValid) {
    throw invalid('Telegram init data signature is invalid', 'INIT_DATA_SIGNATURE_INVALID');
  }

  // 2. Freshness.
  const authDateRaw = params.get('auth_date');
  if (!authDateRaw || !/^\d{1,12}$/.test(authDateRaw)) {
    throw invalid('Telegram init data auth_date is missing or malformed');
  }
  const authDateSeconds = Number(authDateRaw);
  const nowSeconds = Math.floor(now / 1000);
  if (authDateSeconds > nowSeconds + ALLOWED_CLOCK_SKEW_SECONDS) {
    throw invalid('Telegram init data auth_date is in the future');
  }
  if (nowSeconds - authDateSeconds > maxAgeSeconds) {
    throw invalid('Telegram init data has expired', 'INIT_DATA_EXPIRED');
  }

  // 3. User payload.
  const userRaw = params.get('user');
  if (!userRaw) throw invalid('Telegram init data does not contain a user');
  let userJson;
  try {
    userJson = JSON.parse(userRaw);
  } catch {
    throw invalid('Telegram init data user field is not valid JSON');
  }
  const userResult = telegramUserSchema.safeParse(userJson);
  if (!userResult.success) throw invalid('Telegram init data user field is invalid');
  if (userResult.data.is_bot) throw invalid('Bot accounts cannot authenticate');

  return {
    user: userResult.data,
    authDate: new Date(authDateSeconds * 1000),
    expiresAt: new Date((authDateSeconds + maxAgeSeconds) * 1000),
    queryId: params.get('query_id') ?? undefined,
    startParam: params.get('start_param') ?? undefined,
    chatType: params.get('chat_type') ?? undefined,
    chatInstance: params.get('chat_instance') ?? undefined,
  };
}
