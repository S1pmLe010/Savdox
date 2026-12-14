import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { slugify, escapeRegex } from '../../src/utils/text.js';
import { detectImageType } from '../../src/modules/media/image.js';
import { signCloudinaryParams, createCloudinaryStorage } from '../../src/modules/media/storage/cloudinary.storage.js';
import { createLocalStorage } from '../../src/modules/media/storage/local.storage.js';
import { createRateLimiter } from '../../src/middlewares/rate-limit.js';
import { buildCategoryTree } from '../../src/modules/categories/category.service.js';
import { parseEnv } from '../../src/config/env.js';
import { PNG_1X1 } from '../helpers/catalog.js';

describe('slugify', () => {
  it('handles latin, Uzbek apostrophes and Cyrillic', () => {
    assert.equal(slugify("Do'kon №1"), 'dokon-no1');
    assert.equal(slugify('O‘zbek G‘isht'), 'ozbek-gisht');
    assert.equal(slugify('Мебель Центр'), 'mebel-tsentr');
    assert.equal(slugify('Қўғон ҳунар'), 'qogon-hunar');
    assert.equal(slugify('  --Café  Délice--  '), 'cafe-delice');
    assert.equal(slugify('!!!'), '');
    assert.ok(slugify('a'.repeat(200)).length <= 80);
  });

  it('escapes regex metacharacters', () => {
    assert.equal(escapeRegex('a.b*c'), 'a\\.b\\*c');
  });
});

describe('detectImageType', () => {
  it('detects by magic bytes, not by name or header', () => {
    assert.deepEqual(detectImageType(PNG_1X1), { mime: 'image/png', ext: 'png' });
    assert.equal(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])).mime, 'image/jpeg');
    assert.equal(detectImageType(Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'binary')).mime, 'image/webp');
    assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectImageType(Buffer.alloc(3)), null);
  });
});

describe('cloudinary storage', () => {
  it('signs parameters exactly like the documented example', () => {
    // Example from https://cloudinary.com/documentation/authentication_signatures
    const signature = signCloudinaryParams(
      { eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop', public_id: 'sample_image', timestamp: 1315060510 },
      'abcd',
    );
    assert.equal(signature, 'bfd09f95f331f558cbd1320e67aa8d488770583e');
  });

  it('uploads via signed request and maps the response', async () => {
    let captured;
    const storage = createCloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      fetchImpl: async (url, init) => {
        captured = { url, form: init.body };
        return new Response(JSON.stringify({ secure_url: 'https://res.cloudinary.com/x.png', public_id: 'savdox/p/x' }));
      },
    });
    const result = await storage.upload(PNG_1X1, { folder: 'products/1', mime: 'image/png' });
    assert.deepEqual(result, { url: 'https://res.cloudinary.com/x.png', publicId: 'savdox/p/x' });
    assert.equal(captured.url, 'https://api.cloudinary.com/v1_1/demo/image/upload');
    assert.equal(captured.form.get('folder'), 'savdox/products/1');
    assert.equal(captured.form.get('api_key'), 'key');
    assert.equal(captured.form.get('api_secret'), null, 'secret is never sent');
    assert.equal(
      captured.form.get('signature'),
      signCloudinaryParams({ folder: 'savdox/products/1', timestamp: captured.form.get('timestamp') }, 'secret'),
    );
  });

  it('surfaces upload failures', async () => {
    const storage = createCloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'k',
      apiSecret: 's',
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'Invalid Signature' } }), { status: 401 }),
    });
    await assert.rejects(() => storage.upload(PNG_1X1, { folder: 'x', mime: 'image/png' }), /Invalid Signature/);
  });

  it('is required to be fully configured', () => {
    assert.throws(
      () => parseEnv({ MONGODB_URI: 'mongodb://x/y', TELEGRAM_BOT_TOKEN: '1:abcdefghijklmnopqrstuvwxyz0123456789', STORAGE_DRIVER: 'cloudinary' }),
      /CLOUDINARY_API_SECRET/,
    );
  });
});

describe('local storage', () => {
  it('stores, serves path and removes files; rejects traversal', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'savdox-'));
    try {
      const storage = createLocalStorage({ rootDir: dir, publicBaseUrl: 'http://api.test/' });
      const { url, publicId } = await storage.upload(PNG_1X1, { folder: 'products/abc', ext: 'png' });
      assert.match(url, /^http:\/\/api\.test\/uploads\/products\/abc\/[0-9a-f-]+\.png$/);
      assert.deepEqual(await readFile(path.join(dir, publicId)), PNG_1X1);
      await storage.remove(publicId);
      await assert.rejects(() => readFile(path.join(dir, publicId)), { code: 'ENOENT' });
      await assert.rejects(() => storage.remove('../../etc/passwd'), /Invalid storage path/);
      const traversal = await storage.upload(PNG_1X1, { folder: '../../evil', ext: 'png' });
      assert.match(traversal.publicId, /^evil\//);
      assert.ok(path.resolve(dir, traversal.publicId).startsWith(dir));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('rate limiter', () => {
  it('allows up to max requests per window then returns 429', () => {
    const limiter = createRateLimiter({ name: 't', windowMs: 60_000, max: 2, key: () => 'k' });
    const headers = {};
    const res = { set: (k, v) => (headers[k] = v) };
    const results = [];
    for (let i = 0; i < 3; i += 1) limiter({}, res, (error) => results.push(error));
    assert.equal(results[0], undefined);
    assert.equal(results[1], undefined);
    assert.equal(results[2].statusCode, 429);
    assert.equal(results[2].code, 'RATE_LIMITED');
    assert.ok(Number(headers['Retry-After']) > 0);
  });

  it('can be disabled', () => {
    const limiter = createRateLimiter({ name: 't', windowMs: 1000, max: 0, enabled: false });
    let called = false;
    limiter({}, {}, (error) => (called = error === undefined));
    assert.ok(called);
  });
});

describe('buildCategoryTree', () => {
  it('nests children under parents and drops orphans', () => {
    const tree = buildCategoryTree([
      { id: 'a', parentId: null },
      { id: 'b', parentId: 'a' },
      { id: 'c', parentId: 'missing' },
    ]);
    assert.equal(tree.length, 1);
    assert.equal(tree[0].children[0].id, 'b');
  });
});
