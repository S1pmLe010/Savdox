import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyTelegramInitData, buildDataCheckString } from '../../src/modules/auth/telegram-init-data.js';
import { AppError } from '../../src/utils/app-error.js';
import { TEST_BOT_TOKEN, TEST_TELEGRAM_USER, buildSignedInitData } from '../helpers/init-data.js';

const NOW_MS = Date.UTC(2026, 0, 15, 12, 0, 0);
const NOW_S = NOW_MS / 1000;
const options = { botToken: TEST_BOT_TOKEN, maxAgeSeconds: 3600, now: NOW_MS };

function expectAuthError(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof AppError, `expected AppError, got ${error}`);
    assert.equal(error.statusCode, 401);
    assert.equal(error.code, code);
    return true;
  });
}

/** Rewrites one field of signed initData WITHOUT re-signing it. */
function tamper(initData, key, value) {
  const params = new URLSearchParams(initData);
  params.set(key, value);
  return params.toString();
}

describe('verifyTelegramInitData', () => {
  it('accepts a fixture signed with an independent HMAC implementation', () => {
    // Fixture built by hand, mirroring Telegram's documented algorithm, so the
    // test does not depend on the module's own hashing helpers.
    const user = JSON.stringify({ id: 42, first_name: 'Ali', username: 'ali' });
    const fields = { auth_date: String(NOW_S - 10), query_id: 'Q1', user };
    const dataCheckString = Object.keys(fields)
      .sort()
      .map((key) => `${key}=${fields[key]}`)
      .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(TEST_BOT_TOKEN).digest();
    const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
    const initData = new URLSearchParams({ ...fields, hash }).toString();

    const result = verifyTelegramInitData(initData, options);
    assert.equal(result.user.id, 42);
    assert.equal(result.user.first_name, 'Ali');
    assert.equal(result.queryId, 'Q1');
    assert.equal(result.authDate.getTime(), (NOW_S - 10) * 1000);
    assert.equal(result.expiresAt.getTime(), (NOW_S - 10 + 3600) * 1000);
  });

  it('accepts valid initData from the fixture builder', () => {
    const result = verifyTelegramInitData(buildSignedInitData({ authDate: NOW_S - 60 }), options);
    assert.equal(result.user.id, TEST_TELEGRAM_USER.id);
    assert.equal(result.user.username, TEST_TELEGRAM_USER.username);
  });

  it('builds the data-check-string sorted, excluding hash', () => {
    const params = new URLSearchParams('user=u&hash=h&auth_date=1&a=b');
    assert.equal(buildDataCheckString(params), 'a=b\nauth_date=1\nuser=u');
  });

  it('rejects data signed with a different bot token', () => {
    const initData = buildSignedInitData({
      botToken: '999:another_fake_token_abcdefghijklmnopqrstuvwx',
      authDate: NOW_S,
    });
    expectAuthError(() => verifyTelegramInitData(initData, options), 'INIT_DATA_SIGNATURE_INVALID');
  });

  it('rejects a tampered user (identity spoofing)', () => {
    const initData = buildSignedInitData({ authDate: NOW_S });
    const spoofed = tamper(initData, 'user', JSON.stringify({ ...TEST_TELEGRAM_USER, id: 1 }));
    expectAuthError(() => verifyTelegramInitData(spoofed, options), 'INIT_DATA_SIGNATURE_INVALID');
  });

  it('rejects a tampered auth_date (replay extension)', () => {
    const initData = buildSignedInitData({ authDate: NOW_S - 7200 });
    expectAuthError(
      () => verifyTelegramInitData(tamper(initData, 'auth_date', String(NOW_S)), options),
      'INIT_DATA_SIGNATURE_INVALID',
    );
  });

  it('rejects an added field', () => {
    const initData = buildSignedInitData({ authDate: NOW_S });
    expectAuthError(
      () => verifyTelegramInitData(`${initData}&start_param=x`, options),
      'INIT_DATA_SIGNATURE_INVALID',
    );
  });

  it('rejects expired initData', () => {
    const initData = buildSignedInitData({ authDate: NOW_S - 3601 });
    expectAuthError(() => verifyTelegramInitData(initData, options), 'INIT_DATA_EXPIRED');
  });

  it('accepts initData exactly at the max age boundary', () => {
    const initData = buildSignedInitData({ authDate: NOW_S - 3600 });
    assert.ok(verifyTelegramInitData(initData, options));
  });

  it('rejects auth_date too far in the future', () => {
    const initData = buildSignedInitData({ authDate: NOW_S + 3600 });
    expectAuthError(() => verifyTelegramInitData(initData, options), 'INIT_DATA_INVALID');
  });

  it('rejects missing or empty initData', () => {
    expectAuthError(() => verifyTelegramInitData('', options), 'INIT_DATA_MISSING');
    expectAuthError(() => verifyTelegramInitData(undefined, options), 'INIT_DATA_MISSING');
    expectAuthError(() => verifyTelegramInitData({ user: { id: 1 } }, options), 'INIT_DATA_MISSING');
  });

  it('rejects missing or malformed hash', () => {
    const params = new URLSearchParams(buildSignedInitData({ authDate: NOW_S }));
    params.delete('hash');
    expectAuthError(() => verifyTelegramInitData(params.toString(), options), 'INIT_DATA_INVALID');
    params.set('hash', 'not-a-hash');
    expectAuthError(() => verifyTelegramInitData(params.toString(), options), 'INIT_DATA_INVALID');
  });

  it('rejects duplicated fields', () => {
    const initData = buildSignedInitData({ authDate: NOW_S });
    expectAuthError(() => verifyTelegramInitData(`${initData}&auth_date=${NOW_S}`, options), 'INIT_DATA_INVALID');
  });

  it('rejects overly long initData', () => {
    expectAuthError(() => verifyTelegramInitData('a'.repeat(10_000), options), 'INIT_DATA_INVALID');
  });

  it('rejects correctly signed data without a valid user', () => {
    const noUser = new URLSearchParams({ auth_date: String(NOW_S) });
    noUser.set('hash', createHmac('sha256', createHmac('sha256', 'WebAppData').update(TEST_BOT_TOKEN).digest())
      .update(`auth_date=${NOW_S}`).digest('hex'));
    expectAuthError(() => verifyTelegramInitData(noUser.toString(), options), 'INIT_DATA_INVALID');

    const badUser = buildSignedInitData({ authDate: NOW_S, user: { id: 'abc', first_name: 'x' } });
    expectAuthError(() => verifyTelegramInitData(badUser, options), 'INIT_DATA_INVALID');

    const bot = buildSignedInitData({ authDate: NOW_S, user: { id: 5, first_name: 'b', is_bot: true } });
    expectAuthError(() => verifyTelegramInitData(bot, options), 'INIT_DATA_INVALID');
  });

  it('requires server-side configuration', () => {
    assert.throws(() => verifyTelegramInitData('x', { botToken: '', maxAgeSeconds: 10 }), /botToken/);
    assert.throws(() => verifyTelegramInitData('x', { botToken: 't', maxAgeSeconds: 0 }), /maxAgeSeconds/);
  });
});
