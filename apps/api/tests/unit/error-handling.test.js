import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { z } from 'zod';
import { normalizeError } from '../../src/middlewares/error-handler.js';
import { validate } from '../../src/middlewares/validate.js';
import { AppError } from '../../src/utils/app-error.js';

describe('normalizeError', () => {
  it('passes AppError through', () => {
    const error = AppError.conflict('x', 'CART_STORE_CONFLICT');
    assert.equal(normalizeError(error), error);
  });

  it('maps known error types to status codes', () => {
    assert.equal(normalizeError(z.string().safeParse(1).error).statusCode, 400);
    assert.equal(normalizeError({ type: 'entity.parse.failed' }).code, 'INVALID_JSON');
    assert.equal(normalizeError({ type: 'entity.too.large' }).statusCode, 413);
    assert.equal(normalizeError({ code: 11000, keyPattern: { telegramId: 1 } }).statusCode, 409);
    const cast = new mongoose.Error.CastError('ObjectId', 'abc', '_id');
    assert.equal(normalizeError(cast).code, 'INVALID_ID');
  });

  it('keeps 4xx statuses from Express internals', () => {
    const forbidden = Object.assign(new Error('Forbidden /etc'), { status: 403, expose: true });
    assert.equal(normalizeError(forbidden).statusCode, 403);
    assert.doesNotMatch(normalizeError(forbidden).message, /etc/);
    assert.equal(normalizeError(Object.assign(new Error('x'), { statusCode: 404 })).code, 'NOT_FOUND');
    assert.equal(normalizeError(Object.assign(new Error('x'), { status: 503 })).statusCode, 500);
  });

  it('hides internals of unexpected errors', () => {
    const normalized = normalizeError(new Error('connection string mongodb://user:secret@host'));
    assert.equal(normalized.statusCode, 500);
    assert.doesNotMatch(normalized.message, /secret/);
  });
});

describe('validate middleware', () => {
  const middleware = validate({ body: z.object({ name: z.string().min(2) }), query: z.object({ page: z.coerce.number().default(1) }) });

  it('stores parsed values and strips unknown keys', () => {
    const req = { body: { name: 'Ali', role: 'admin' }, query: {} };
    let nextArg = 'not-called';
    middleware(req, {}, (arg) => (nextArg = arg));
    assert.equal(nextArg, undefined);
    assert.deepEqual(req.body, { name: 'Ali' });
    assert.deepEqual(req.validated.query, { page: 1 });
  });

  it('forwards a 400 VALIDATION_ERROR with details', () => {
    const req = { body: { name: 1 }, query: {} };
    let nextArg;
    middleware(req, {}, (arg) => (nextArg = arg));
    assert.equal(nextArg.statusCode, 400);
    assert.equal(nextArg.code, 'VALIDATION_ERROR');
    assert.equal(nextArg.details[0].location, 'body');
    assert.equal(nextArg.details[0].path, 'name');
  });
});
