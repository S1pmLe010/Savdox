import { AppError } from '../utils/app-error.js';

/**
 * Fixed-window, in-memory rate limiter.
 *
 * Limits are per API process. That is adequate for a single-instance MVP;
 * when running several instances, replace the store with Redis behind the
 * same interface.
 *
 * @param {{ windowMs: number, max: number, enabled?: boolean, name: string,
 *           key?: (req: import('express').Request) => string }} options
 */
export function createRateLimiter({ windowMs, max, enabled = true, name, key }) {
  if (!enabled) return (_req, _res, next) => next();

  const hits = new Map();
  const keyOf = key ?? ((req) => (req.user ? `u:${req.user._id}` : `ip:${req.ip}`));

  // Periodically drop expired windows so memory stays bounded.
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits) if (entry.resetAt <= now) hits.delete(k);
  }, windowMs);
  sweeper.unref();

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const k = `${name}:${keyOf(req)}`;
    let entry = hits.get(k);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(k, entry);
    }
    entry.count += 1;

    res.set('RateLimit-Limit', String(max));
    res.set('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later'));
    }
    return next();
  };
}
