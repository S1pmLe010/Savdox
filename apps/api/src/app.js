import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createAuthenticate } from './modules/auth/auth.middleware.js';
import { createUserRouter } from './modules/users/user.routes.js';
import { notFoundHandler } from './middlewares/not-found.js';
import { errorHandler } from './middlewares/error-handler.js';

export const API_PREFIX = '/api/v1';

/**
 * Builds the Express application. Configuration is injected (instead of read
 * from process.env here) so tests can create isolated app instances.
 *
 * @param {ReturnType<import('./config/env.js').parseEnv>} config
 */
export function createApp(config) {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(helmet());
  app.use(
    cors({
      origin: config.CORS_ORIGINS.length > 0 ? config.CORS_ORIGINS : false,
      allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    }),
  );
  app.use(express.json({ limit: config.JSON_BODY_LIMIT }));

  const authService = createAuthService({
    botToken: config.TELEGRAM_BOT_TOKEN,
    maxAgeSeconds: config.TELEGRAM_AUTH_MAX_AGE_SECONDS,
  });
  const authenticate = createAuthenticate(authService);

  const api = express.Router();
  api.use('/health', createHealthRouter());
  api.use('/auth', createAuthRouter({ authService }));
  api.use('/users', createUserRouter({ authenticate }));
  app.use(API_PREFIX, api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
