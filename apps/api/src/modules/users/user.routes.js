import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { objectIdSchema } from '../../utils/schemas.js';
import { createUserController } from './user.controller.js';

/** @param {{ authenticate: import('express').RequestHandler, adminTelegramIds: number[] }} deps */
export function createUserRouter({ authenticate, adminTelegramIds }) {
  const router = Router();
  const controller = createUserController({ adminTelegramIds });
  router.get('/me', authenticate, controller.getMe);
  return router;
}

/** Admin: /admin/users */
export function createAdminUserRouter({ adminTelegramIds }) {
  const router = Router();
  const controller = createUserController({ adminTelegramIds });
  router.patch(
    '/:userId/block',
    validate({ params: z.object({ userId: objectIdSchema }), body: z.object({ isBlocked: z.boolean() }) }),
    controller.adminSetBlocked,
  );
  return router;
}
