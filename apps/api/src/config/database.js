import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

/**
 * MongoDB / Mongoose connection management.
 *
 * Order creation (Phase 3) relies on multi-document transactions, which
 * MongoDB only supports on replica sets or sharded clusters. A standalone
 * server works for Phase 1, but a warning is logged at startup.
 */

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersAttached = false;

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (error) => logger.error('MongoDB connection error', { message: error.message }));
}

/**
 * Builds the options passed to mongoose.connect.
 * @param {{ serverSelectionTimeoutMS?: number }} [options]
 */
export function buildConnectionOptions({ serverSelectionTimeoutMS = 10_000 } = {}) {
  return {
    serverSelectionTimeoutMS,
    // Indexes are built automatically in development/test; in production they
    // should be created deliberately (see docs/database.md).
    autoIndex: process.env.NODE_ENV !== 'production',
  };
}

/**
 * Opens the shared Mongoose connection.
 * @param {string} uri
 * @param {{ serverSelectionTimeoutMS?: number }} [options]
 */
export async function connectDatabase(uri, options = {}) {
  if (!uri) throw new Error('A MongoDB connection URI is required');
  mongoose.set('strictQuery', true);
  attachConnectionListeners();
  await mongoose.connect(uri, buildConnectionOptions(options));
  logger.info('MongoDB connected', { database: mongoose.connection.name });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}

/** Human-readable connection state: connected, connecting, disconnected, ... */
export function getDatabaseState() {
  return READY_STATES[mongoose.connection.readyState] ?? 'unknown';
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

/**
 * Reports whether the connected deployment supports multi-document
 * transactions (replica set member or mongos router).
 */
export async function supportsTransactions() {
  if (!isDatabaseConnected()) return false;
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  return Boolean(hello.setName) || hello.msg === 'isdbgrid';
}
