import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createAuthenticate } from './modules/auth/auth.middleware.js';
import { createUserRouter } from './modules/users/user.routes.js';
import { createCategoryRouter } from './modules/categories/category.routes.js';
import { createStoreService } from './modules/stores/store.service.js';
import { createStoreRouter, createSellerStoreRouter } from './modules/stores/store.routes.js';
import { createProductService } from './modules/products/product.service.js';
import { createProductRouter, createSellerProductRouter } from './modules/products/product.routes.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createCartRouter } from './modules/cart/cart.routes.js';
import { createOrderRouter, createSellerOrderRouter } from './modules/orders/order.routes.js';
import { createStorage } from './modules/media/storage/index.js';
import { createImageUpload } from './modules/media/image.js';
import { createRequireAdmin } from './middlewares/require-admin.js';
import { createRateLimiter } from './middlewares/rate-limit.js';
import { notFoundHandler } from './middlewares/not-found.js';
import { logger } from './utils/logger.js';
import { createTelegramWebhookRouter } from './modules/telegram/webhook.routes.js';
import { errorHandler } from './middlewares/error-handler.js';

export const API_PREFIX = '/api/v1';

const MINUTE = 60_000;

/** Applies a limiter only to state-changing requests. */
function onlyWrites(limiter) {
  return (req, res, next) => (req.method === 'GET' || req.method === 'HEAD' ? next() : limiter(req, res, next));
}

/**
 * Builds the Express application. Configuration and infrastructure are
 * injected so tests can create isolated app instances.
 *
 * @param {ReturnType<import('./config/env.js').parseEnv>} config
 * @param {{ storage?: ReturnType<typeof createStorage> }} [deps]
 */
/**
 * @param {object} config validated env
 * @param {{ storage?: object, bot?: import('telegraf').Telegraf }} [deps]
 *   `bot` is mounted at /telegram/webhook only when BOT_MODE=webhook.
 */
export function createApp(config, { storage = createStorage(config), bot } = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // The Mini App may be served from this origin (WEB_DIST_DIR). Telegram Web
      // (web.telegram.org) shows Mini Apps in an iframe, so framing is allowed for
      // Telegram origins only, via CSP frame-ancestors (X-Frame-Options cannot express that).
      frameguard: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://telegram.org'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'self'", 'https://web.telegram.org', 'https://*.telegram.org'],
        },
      },
    }),
  );
  app.use(
    cors({
      origin: config.CORS_ORIGINS.length > 0 ? config.CORS_ORIGINS : false,
      allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
      exposedHeaders: ['Idempotent-Replayed', 'Retry-After', 'RateLimit-Limit', 'RateLimit-Remaining'],
    }),
  );
  app.use(express.json({ limit: config.JSON_BODY_LIMIT }));

  if (storage.driver === 'local') {
    app.use('/uploads', express.static(path.resolve(config.LOCAL_UPLOAD_DIR), { fallthrough: false, index: false }));
  }

  // --- cross-cutting -------------------------------------------------------
  const rateLimitEnabled = config.RATE_LIMIT_ENABLED;
  const authLimiter = createRateLimiter({ name: 'auth', windowMs: MINUTE, max: 30, enabled: rateLimitEnabled });
  const writeLimiter = onlyWrites(
    createRateLimiter({ name: 'write', windowMs: MINUTE, max: 60, enabled: rateLimitEnabled }),
  );
  const uploadLimiter = createRateLimiter({ name: 'upload', windowMs: MINUTE, max: 20, enabled: rateLimitEnabled });
  const imageUpload = createImageUpload(config.UPLOAD_MAX_BYTES);

  const authService = createAuthService({
    botToken: config.TELEGRAM_BOT_TOKEN,
    maxAgeSeconds: config.TELEGRAM_AUTH_MAX_AGE_SECONDS,
  });
  const authenticate = createAuthenticate(authService);
  const adminTelegramIds = config.ADMIN_TELEGRAM_IDS;
  const requireAdmin = createRequireAdmin(adminTelegramIds);

  const storeService = createStoreService({ storage, maxStoresPerOwner: config.MAX_STORES_PER_OWNER });
  const productService = createProductService({ storage });

  // --- routes --------------------------------------------------------------
  const api = express.Router();
  api.use('/health', createHealthRouter());
  api.use('/auth', authLimiter, createAuthRouter({ authService }));
  api.use('/users', createUserRouter({ authenticate, adminTelegramIds, writeLimiter }));

  api.use('/categories', createCategoryRouter());
  api.use('/stores', createStoreRouter({ storeService }));
  api.use('/products', createProductRouter({ productService }));

  api.use(
    '/seller/stores',
    authenticate,
    writeLimiter,
    createSellerStoreRouter({ storeService, imageUpload, uploadLimiter }),
  );
  api.use(
    '/seller/products',
    authenticate,
    writeLimiter,
    createSellerProductRouter({ productService, imageUpload, uploadLimiter }),
  );

  api.use('/cart', authenticate, writeLimiter, createCartRouter());
  api.use('/orders', authenticate, writeLimiter, createOrderRouter());
  api.use('/seller/orders', authenticate, writeLimiter, createSellerOrderRouter());

  api.use('/admin', createAdminRouter({ authenticate, requireAdmin, storeService, adminTelegramIds, writeLimiter }));

  if (bot && config.BOT_MODE === 'webhook') {
    api.use('/telegram', createTelegramWebhookRouter({ bot, secret: config.TELEGRAM_WEBHOOK_SECRET, logger }));
  }

  app.use(API_PREFIX, api);

  if (config.WEB_DIST_DIR) {
    // Built Mini App. Hashed assets are immutable; index.html must always be revalidated.
    app.use(
      express.static(path.resolve(config.WEB_DIST_DIR), {
        index: 'index.html',
        setHeaders(res, filePath) {
          res.setHeader('Cache-Control', filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable');
        },
      }),
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
