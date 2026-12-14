/**
 * Minimal structured logger. Emits one JSON line per entry so logs can be
 * ingested by any log collector. Swap for pino later if needed — callers only
 * depend on the info/warn/error/debug interface.
 */

function write(level, message, meta) {
  if (process.env.NODE_ENV === 'test' && process.env.LOG_IN_TESTS !== 'true') return;
  const entry = { time: new Date().toISOString(), level, message, ...meta };
  const line = JSON.stringify(entry);
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (message, meta) => {
    if (process.env.NODE_ENV === 'development') write('debug', message, meta);
  },
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
};
