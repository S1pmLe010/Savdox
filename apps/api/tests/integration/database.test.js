import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase, supportsTransactions } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { buildSignedInitData, buildTestConfig, TEST_TELEGRAM_USER } from '../helpers/init-data.js';

/**
 * Integration tests against a real MongoDB. Enabled only when
 * MONGODB_URI_TEST is set (see .env.test.example). The test database is
 * dropped before and after the run.
 */
const uri = process.env.MONGODB_URI_TEST;
const skip = uri ? false : 'MONGODB_URI_TEST is not set';

describe('MongoDB integration', { skip }, () => {
  let app;

  before(async () => {
    await connectDatabase(uri, { serverSelectionTimeoutMS: 5000 });
    if (!/test/i.test(mongoose.connection.name)) {
      throw new Error(`Refusing to run destructive tests against database "${mongoose.connection.name}"`);
    }
    await mongoose.connection.dropDatabase();
    await User.syncIndexes();
    app = createApp(buildTestConfig());
  });

  after(async () => {
    if (mongoose.connection.readyState === 1 && /test/i.test(mongoose.connection.name)) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDatabase();
  });

  it('GET /api/v1/health returns 200 when connected', async () => {
    const res = await request(app).get('/api/v1/health').expect(200);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(res.body.data.services.database, 'connected');
  });

  it('detects transaction support', async () => {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.equal(await supportsTransactions(), Boolean(hello.setName) || hello.msg === 'isdbgrid');
  });

  it('POST /auth/telegram creates the user from verified data', async () => {
    const res = await request(app).post('/api/v1/auth/telegram').send({ initData: buildSignedInitData() }).expect(200);
    const { user, auth } = res.body.data;
    assert.equal(user.telegramId, TEST_TELEGRAM_USER.id);
    assert.equal(user.firstName, 'Test');
    assert.equal(user.username, 'test_user');
    assert.equal(auth.scheme, 'tma');
    assert.ok(new Date(auth.expiresAt) > new Date(auth.authDate));
    const stored = await User.findOne({ telegramId: TEST_TELEGRAM_USER.id }).lean();
    assert.ok(stored.lastLoginAt);
    assert.equal(stored.isBlocked, false);
  });

  it('repeated login updates the profile without duplicating the user', async () => {
    const updated = { ...TEST_TELEGRAM_USER, first_name: 'Renamed' };
    delete updated.username;
    await request(app).post('/api/v1/auth/telegram').send({ initData: buildSignedInitData({ user: updated }) }).expect(200);
    const users = await User.find({ telegramId: TEST_TELEGRAM_USER.id }).lean();
    assert.equal(users.length, 1);
    assert.equal(users[0].firstName, 'Renamed');
    assert.equal(users[0].username, undefined);
  });

  it('concurrent first logins create exactly one user', async () => {
    const user = { id: 555000111, first_name: 'Race' };
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        request(app).post('/api/v1/auth/telegram').send({ initData: buildSignedInitData({ user }) }),
      ),
    );
    const statuses = results.map((r) => r.value?.status);
    // Every request either succeeds or hits the unique index (409) — never a duplicate document.
    assert.ok(statuses.every((s) => s === 200 || s === 409), `unexpected statuses ${statuses}`);
    assert.equal(await User.countDocuments({ telegramId: user.id }), 1);
  });

  it('GET /users/me returns the authenticated user', async () => {
    const res = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `tma ${buildSignedInitData()}`)
      .expect(200);
    assert.equal(res.body.data.user.telegramId, TEST_TELEGRAM_USER.id);
    assert.equal(res.body.data.user.isBlocked, undefined, 'internal flags are not exposed');
  });

  it('authenticated reads do not write to the user document', async () => {
    const before = await User.findOne({ telegramId: TEST_TELEGRAM_USER.id }).lean();
    await request(app).get('/api/v1/users/me').set('Authorization', `tma ${buildSignedInitData()}`).expect(200);
    const after = await User.findOne({ telegramId: TEST_TELEGRAM_USER.id }).lean();
    assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime());
  });

  it('first authenticated request creates the user without a prior login', async () => {
    const user = { id: 888000222, first_name: 'Direct' };
    await request(app).get('/api/v1/users/me').set('Authorization', `tma ${buildSignedInitData({ user })}`).expect(200);
    assert.equal(await User.countDocuments({ telegramId: user.id }), 1);
  });

  it('blocked users are rejected with 403', async () => {
    await User.updateOne({ telegramId: TEST_TELEGRAM_USER.id }, { isBlocked: true });
    const login = await request(app).post('/api/v1/auth/telegram').send({ initData: buildSignedInitData() }).expect(403);
    assert.equal(login.body.error.code, 'USER_BLOCKED');
    await request(app).get('/api/v1/users/me').set('Authorization', `tma ${buildSignedInitData()}`).expect(403);
    await User.updateOne({ telegramId: TEST_TELEGRAM_USER.id }, { isBlocked: false });
  });

  it('enforces model validation', async () => {
    await assert.rejects(() => User.create({ telegramId: -1, firstName: 'x' }), mongoose.Error.ValidationError);
    await assert.rejects(() => User.create({ telegramId: 7, firstName: 'x', phone: 'abc' }), mongoose.Error.ValidationError);
    await assert.rejects(() => User.create({ telegramId: TEST_TELEGRAM_USER.id, firstName: 'dup' }), { code: 11000 });
  });
});
