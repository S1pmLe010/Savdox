import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { Telegram } from 'telegraf';
import { parseEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { autoSetupBot, webhookUrlFor } from '../../src/modules/telegram/setup.js';
import { TEST_BOT_TOKEN, buildTestConfig } from '../helpers/init-data.js';
import { startFakeTelegram } from '../helpers/fake-telegram.js';

const base = { MONGODB_URI: 'mongodb://localhost/x', TELEGRAM_BOT_TOKEN: '123456:abcdefghijklmnopqrstuvwxyz_ABCDEFG' };
const SECRET = 's'.repeat(40);

describe('single-service deploy configuration', () => {
  it('derives MINI_APP_URL from an https PUBLIC_BASE_URL when the API serves the web app', () => {
    const env = parseEnv({ ...base, WEB_DIST_DIR: '/app/dist', PUBLIC_BASE_URL: 'https://savdox.up.railway.app/' });
    assert.equal(env.MINI_APP_URL, 'https://savdox.up.railway.app');
  });
  it('keeps an explicit MINI_APP_URL and never derives an http one', () => {
    assert.equal(parseEnv({ ...base, WEB_DIST_DIR: '/d', PUBLIC_BASE_URL: 'https://a.app', MINI_APP_URL: 'https://b.app' }).MINI_APP_URL, 'https://b.app');
    assert.equal(parseEnv({ ...base, WEB_DIST_DIR: '/d' }).MINI_APP_URL, undefined);
  });
  it('allows BOT_AUTO_SETUP only for an https webhook deployment', () => {
    assert.throws(() => parseEnv({ ...base, BOT_AUTO_SETUP: 'true' }), /requires BOT_MODE=webhook/);
    assert.throws(
      () => parseEnv({ ...base, BOT_AUTO_SETUP: 'true', BOT_MODE: 'webhook', TELEGRAM_WEBHOOK_SECRET: SECRET }),
      /PUBLIC_BASE_URL must be https/,
    );
    const env = parseEnv({ ...base, BOT_AUTO_SETUP: 'true', BOT_MODE: 'webhook', TELEGRAM_WEBHOOK_SECRET: SECRET, PUBLIC_BASE_URL: 'https://a.app' });
    assert.equal(env.BOT_AUTO_SETUP, true);
    assert.equal(webhookUrlFor(env.PUBLIC_BASE_URL), 'https://a.app/api/v1/telegram/webhook');
  });
});

describe('serving the Mini App', () => {
  let dir;
  let app;
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'savdox-web-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1)');
    app = createApp(buildTestConfig({ WEB_DIST_DIR: dir }));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('serves index.html without caching and lets only Telegram frame it', async () => {
    const res = await request(app).get('/').expect(200);
    assert.match(res.text, /id="root"/);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.equal(res.headers['x-frame-options'], undefined);
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /frame-ancestors 'self' https:\/\/web\.telegram\.org https:\/\/\*\.telegram\.org/);
    assert.match(csp, /script-src 'self' https:\/\/telegram\.org/);
    assert.match(csp, /connect-src 'self'/);
  });

  it('caches hashed assets forever and keeps API 404s as JSON', async () => {
    const asset = await request(app).get('/assets/index-abc123.js').expect(200);
    assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable');
    const missing = await request(app).get('/api/v1/nope').expect(404);
    assert.equal(missing.body.success, false);
    await request(app).get('/../package.json').expect(404);
  });

  it('does not serve the web app unless WEB_DIST_DIR is set', async () => {
    await request(createApp(buildTestConfig())).get('/').expect(404);
  });
});

describe('BOT_AUTO_SETUP', () => {
  it('registers webhook, commands and menu button; logs failures without throwing', async () => {
    const fake = await startFakeTelegram();
    const logs = [];
    const logger = { info: (m) => logs.push(['info', m]), error: (m) => logs.push(['error', m]), warn() {} };
    const telegram = new Telegram(TEST_BOT_TOKEN, { apiRoot: fake.apiRoot });
    const config = { PUBLIC_BASE_URL: 'https://a.app', TELEGRAM_WEBHOOK_SECRET: SECRET, MINI_APP_URL: 'https://a.app' };
    await autoSetupBot(telegram, config, logger);
    assert.deepEqual(fake.calls.map((c) => c.method), ['setWebhook', 'setMyCommands', 'setMyCommands', 'setChatMenuButton']);
    const hook = fake.callsOf('setWebhook')[0].body;
    assert.equal(hook.url, 'https://a.app/api/v1/telegram/webhook');
    assert.equal(hook.secret_token, SECRET);
    assert.deepEqual(hook.allowed_updates, ['message', 'callback_query']);
    await fake.close();

    // Telegram unreachable: every step logs an error, nothing throws.
    logs.length = 0;
    await autoSetupBot(telegram, config, logger);
    assert.equal(logs.filter(([level]) => level === 'error').length, 3);
  });
});
