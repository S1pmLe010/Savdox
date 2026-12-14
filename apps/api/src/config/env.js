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
  return Object.freeze(result.data);
}

let cachedEnv;

/** Returns the validated configuration for the current process (memoised). */
export function getEnv() {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}
