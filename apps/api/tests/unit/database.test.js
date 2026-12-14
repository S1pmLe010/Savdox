import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConnectionOptions,
  connectDatabase,
  disconnectDatabase,
  getDatabaseState,
  isDatabaseConnected,
  supportsTransactions,
} from '../../src/config/database.js';

describe('database configuration', () => {
  it('builds connection options with the configured timeout', () => {
    assert.equal(buildConnectionOptions({ serverSelectionTimeoutMS: 1234 }).serverSelectionTimeoutMS, 1234);
    assert.equal(buildConnectionOptions().serverSelectionTimeoutMS, 10_000);
  });

  it('reports disconnected state before connecting', async () => {
    assert.equal(getDatabaseState(), 'disconnected');
    assert.equal(isDatabaseConnected(), false);
    assert.equal(await supportsTransactions(), false);
  });

  it('requires a connection URI', async () => {
    await assert.rejects(() => connectDatabase(''), /URI is required/);
  });

  it('fails fast when the server is unreachable', async () => {
    const started = Date.now();
    await assert.rejects(() => connectDatabase('mongodb://127.0.0.1:1/savdox', { serverSelectionTimeoutMS: 300 }));
    assert.ok(Date.now() - started < 5000);
    await disconnectDatabase();
    assert.equal(isDatabaseConnected(), false);
  });
});
