import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { objectIdSchema, phoneSchema } from '../../utils/schemas.js';
import { createUserController } from './user.controller.js';

/** @param {{ authenticate: import('express').RequestHandler, adminTelegramIds: number[], writeLimiter: import('express').RequestHandler }} deps */
export function createUserRouter({ authenticate, adminTelegramIds, writeLimiter }) {
  const router = Router();
  const controller = createUserController({ adminTelegramIds });
  router.get('/me', authenticate, controller.getMe);
  router.patch(
    '/me',
    authenticate,
    writeLimiter,
    validate({
      body: z
        .object({ phone: phoneSchema.nullable().optional() })
        .refine((body) => Object.keys(body).length > 0, 'At least one field must be provided'),
    }),
    controller.updateMe,
  );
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
