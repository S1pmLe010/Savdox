import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';
import { TEST_BOT_TOKEN } from '../helpers/init-data.js';

const base = { MONGODB_URI: 'mongodb://localhost:27017/savdox', TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN };

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    assert.equal(env.NODE_ENV, 'development');
    assert.equal(env.PORT, 4000);
    assert.equal(env.TELEGRAM_AUTH_MAX_AGE_SECONDS, 86400);
    assert.deepEqual(env.CORS_ORIGINS, []);
    assert.equal(env.TRUST_PROXY, false);
    assert.ok(Object.isFrozen(env));
  });

  it('coerces and parses values', () => {
    const env = parseEnv({
      ...base,
      PORT: '8080',
      TELEGRAM_AUTH_MAX_AGE_SECONDS: '600',
      CORS_ORIGINS: 'https://a.example, https://b.example',
      TRUST_PROXY: 'true',
    });
    assert.equal(env.PORT, 8080);
    assert.equal(env.TELEGRAM_AUTH_MAX_AGE_SECONDS, 600);
    assert.deepEqual(env.CORS_ORIGINS, ['https://a.example', 'https://b.example']);
    assert.equal(env.TRUST_PROXY, true);
    assert.equal(parseEnv({ ...base, TRUST_PROXY: 'false' }).TRUST_PROXY, false);
    assert.throws(() => parseEnv({ ...base, TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
  });

  it('requires MONGODB_URI and TELEGRAM_BOT_TOKEN', () => {
    assert.throws(() => parseEnv({}), /MONGODB_URI[\s\S]*TELEGRAM_BOT_TOKEN/);
  });

  it('rejects malformed values', () => {
    assert.throws(() => parseEnv({ ...base, MONGODB_URI: 'http://localhost' }), /MONGODB_URI/);
    assert.throws(() => parseEnv({ ...base, TELEGRAM_BOT_TOKEN: 'abc' }), /TELEGRAM_BOT_TOKEN/);
    assert.throws(() => parseEnv({ ...base, PORT: '70000' }), /PORT/);
    assert.throws(() => parseEnv({ ...base, TELEGRAM_AUTH_MAX_AGE_SECONDS: '-5' }), /TELEGRAM_AUTH_MAX_AGE_SECONDS/);
  });

  it('does not echo secret values in error messages', () => {
    const secret = '123:short';
    assert.throws(
      () => parseEnv({ ...base, TELEGRAM_BOT_TOKEN: secret }),
      (error) => !error.message.includes(secret),
    );
  });
});
