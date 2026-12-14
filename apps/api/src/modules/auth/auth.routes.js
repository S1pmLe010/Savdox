import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { telegramLoginBodySchema } from './auth.validation.js';
import { createAuthController } from './auth.controller.js';

/** @param {{ authService: ReturnType<import('./auth.service.js').createAuthService> }} deps */
export function createAuthRouter({ authService }) {
  const router = Router();
  const controller = createAuthController(authService);
  router.post('/telegram', validate({ body: telegramLoginBodySchema }), controller.telegramLogin);
  return router;
}
