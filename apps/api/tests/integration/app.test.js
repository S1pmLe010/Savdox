import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { buildSignedInitData, buildTestConfig } from '../helpers/init-data.js';

// These tests run without a database: every request here is rejected
// before any database access happens.
const app = createApp(buildTestConfig());

describe('HTTP API without database', () => {
  it('GET /api/v1/health reports degraded (503) when MongoDB is not connected', async () => {
    const res = await request(app).get('/api/v1/health').expect(503);
    assert.equal(res.body.success, false);
    assert.equal(res.body.data.status, 'degraded');
    assert.equal(res.body.data.services.database, 'disconnected');
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist').expect(404);
    assert.deepEqual(res.body, {
      success: false,
      error: { code: 'ROUTE_NOT_FOUND', message: 'Route GET /api/v1/does-not-exist not found' },
    });
  });

  it('sets security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/v1/health');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  });

  it('POST /auth/telegram rejects a missing initData with 400', async () => {
    const res = await request(app).post('/api/v1/auth/telegram').send({}).expect(400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.equal(res.body.error.details[0].path, 'initData');
  });

  it('POST /auth/telegram rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/v1/auth/telegram')
      .set('Content-Type', 'application/json')
      .send('{"initData":')
      .expect(400);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });

  it('POST /auth/telegram rejects forged initData with 401', async () => {
    const forged = buildSignedInitData({ botToken: '999:attacker_token_abcdefghijklmnopqrstuvwxyz' });
    const res = await request(app).post('/api/v1/auth/telegram').send({ initData: forged }).expect(401);
    assert.equal(res.body.error.code, 'INIT_DATA_SIGNATURE_INVALID');
  });

  it('POST /auth/telegram rejects expired initData with 401', async () => {
    const expired = buildSignedInitData({ authDate: Math.floor(Date.now() / 1000) - 7200 });
    const res = await request(app).post('/api/v1/auth/telegram').send({ initData: expired }).expect(401);
    assert.equal(res.body.error.code, 'INIT_DATA_EXPIRED');
  });

  it('POST /auth/telegram ignores a client-supplied user id', async () => {
    const res = await request(app)
      .post('/api/v1/auth/telegram')
      .send({ initData: 'user=%7B%22id%22%3A1%7D', telegramId: 1, role: 'admin' })
      .expect(401);
    assert.equal(res.body.error.code, 'INIT_DATA_INVALID');
  });

  it('GET /users/me requires the tma Authorization header', async () => {
    const missing = await request(app).get('/api/v1/users/me').expect(401);
    assert.equal(missing.body.error.code, 'UNAUTHORIZED');
    await request(app).get('/api/v1/users/me').set('Authorization', 'Bearer abc').expect(401);
    const forged = await request(app).get('/api/v1/users/me').set('Authorization', 'tma auth_date=1&hash=00').expect(401);
    assert.equal(forged.body.error.code, 'INIT_DATA_INVALID');
  });
});
