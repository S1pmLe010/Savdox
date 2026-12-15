import { z } from 'zod';

/**
 * Environment configuration.
 *
 * All configuration is read from process.env exactly once, validated with Zod
 * and exposed as a frozen object. The process refuses to start with invalid
 * configuration so misconfiguration is caught at boot, not at request time.
 */

// Note: in Zod 4 a .default() placed AFTER .transform() skips the transform,
// so these helpers take the default first.
const booleanFromString = (defaultValue) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(defaultValue)
    .transform((value) => value === 'true' || value === '1');

const commaSeparatedList = (defaultValue) =>
  z
    .string()
    .default(defaultValue)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  MONGODB_URI: z
    .string({ error: 'MONGODB_URI is required' })
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),

  TELEGRAM_BOT_TOKEN: z
    .string({ error: 'TELEGRAM_BOT_TOKEN is required' })
    .regex(/^\d+:[A-Za-z0-9_-]{30,}$/, 'TELEGRAM_BOT_TOKEN has an invalid format'),
  /** Maximum accepted age of Telegram initData (auth_date), in seconds. */
  TELEGRAM_AUTH_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86_400),

  /** Comma-separated list of allowed browser origins. Empty = no cross-origin access. */
  CORS_ORIGINS: commaSeparatedList(''),
  /** Express "trust proxy" setting; enable only behind a known reverse proxy. */
  TRUST_PROXY: booleanFromString('false'),
  JSON_BODY_LIMIT: z.string().default('100kb'),

  /**
   * Comma-separated Telegram user ids with platform admin rights.
   * Admin rights are granted ONLY here (server side), never from client input.
   */
  ADMIN_TELEGRAM_IDS: commaSeparatedList('').pipe(
    z.array(
      z
        .string()
        .regex(/^[1-9]\d{0,15}$/, 'ADMIN_TELEGRAM_IDS must contain positive integer Telegram ids')
        .transform(Number),
    ),
  ),

  /** Maximum number of stores one user may own. */
  MAX_STORES_PER_OWNER: z.coerce.number().int().min(1).max(100).default(3),

  /** Image storage: "local" (development) or "cloudinary". */
  STORAGE_DRIVER: z.enum(['local', 'cloudinary']).default('local'),
  /** local driver: directory for uploaded files and the public URL they are served from. */
  LOCAL_UPLOAD_DIR: z.string().default('uploads'),
  PUBLIC_BASE_URL: z.url().default('http://localhost:4000'),
  /** cloudinary driver credentials (required when STORAGE_DRIVER=cloudinary). */
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  /** Maximum size of one uploaded image, in bytes (default 5 MB). */
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(10_240).max(20 * 1024 * 1024).default(5 * 1024 * 1024),

  /** In-memory rate limiting (per process). */
  RATE_LIMIT_ENABLED: booleanFromString('true'),

  /**
   * Telegram bot updates: "off" (default), "polling" (getUpdates; ONE process only)
   * or "webhook" (POST /api/v1/telegram/webhook, verified by TELEGRAM_WEBHOOK_SECRET).
   */
  BOT_MODE: z.enum(['off', 'polling', 'webhook']).default('off'),
  /** Secret Telegram sends in X-Telegram-Bot-Api-Secret-Token (required for webhook mode). */
  TELEGRAM_WEBHOOK_SECRET: z
    .string()
    .regex(/^[A-Za-z0-9_-]{32,256}$/, 'TELEGRAM_WEBHOOK_SECRET must be 32-256 characters: A-Z, a-z, 0-9, _ or -')
    .optional(),
  /** Bot API base URL. Only change it for a self-hosted Bot API server or tests. */
  TELEGRAM_API_ROOT: z.url().default('https://api.telegram.org'),
  /** Public HTTPS URL of the Mini App; used for "Open" buttons in bot messages. */
  MINI_APP_URL: z
    .url()
    .refine((value) => value.startsWith('https://'), 'MINI_APP_URL must be an https:// URL (Telegram requirement)')
    .optional(),

  /** Sends queued notifications through the bot (the outbox is always written). */
  NOTIFICATIONS_ENABLED: booleanFromString('false'),
  NOTIFICATION_POLL_INTERVAL_MS: z.coerce.number().int().min(200).max(60_000).default(2000),
  /** Notifications older than this are not sent any more (marked "expired"). */
  NOTIFICATION_MAX_AGE_SECONDS: z.coerce.number().int().min(60).default(86_400),

  /** Serve the built Mini App (apps/web/dist) from this directory at "/" (single-service deploys). */
  WEB_DIST_DIR: z.string().optional(),
  /**
   * BOT_MODE=webhook only: on startup register the webhook
   * (PUBLIC_BASE_URL + /api/v1/telegram/webhook), bot commands and the menu button.
   */
  BOT_AUTO_SETUP: booleanFromString('false'),
  /** Create missing default categories on startup (idempotent; never changes existing ones). */
  SEED_CATEGORIES_ON_START: booleanFromString('false'),
}).superRefine((env, ctx) => {
  if (env.BOT_AUTO_SETUP && env.BOT_MODE !== 'webhook') {
    ctx.addIssue({ code: 'custom', path: ['BOT_AUTO_SETUP'], message: 'BOT_AUTO_SETUP requires BOT_MODE=webhook' });
  }
  if (env.BOT_AUTO_SETUP && !env.PUBLIC_BASE_URL.startsWith('https://')) {
    ctx.addIssue({ code: 'custom', path: ['PUBLIC_BASE_URL'], message: 'PUBLIC_BASE_URL must be https:// when BOT_AUTO_SETUP=true' });
  }
  if (env.BOT_MODE === 'webhook' && !env.TELEGRAM_WEBHOOK_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['TELEGRAM_WEBHOOK_SECRET'], message: 'TELEGRAM_WEBHOOK_SECRET is required when BOT_MODE=webhook' });
  }
  if (env.STORAGE_DRIVER === 'cloudinary') {
    for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when STORAGE_DRIVER=cloudinary` });
    }
  }
});

/**
 * Parses and validates an environment object.
 * Exported separately so it can be unit-tested without touching process.env.
 *
 * @param {Record<string, string | undefined>} source
 */
export function parseEnv(source) {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = result.data;
  // Single-service deploy: the Mini App is served by this API, on the same https origin.
  if (!env.MINI_APP_URL && env.WEB_DIST_DIR && env.PUBLIC_BASE_URL.startsWith('https://')) {
    env.MINI_APP_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  }
  return Object.freeze(env);
}

let cachedEnv;

/** Returns the validated configuration for the current process (memoised). */
export function getEnv() {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}
