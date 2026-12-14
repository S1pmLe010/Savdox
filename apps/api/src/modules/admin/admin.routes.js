import { Router } from 'express';
import { createAdminCategoryRouter } from '../categories/category.routes.js';
import { createAdminStoreRouter } from '../stores/store.routes.js';
import { createAdminUserRouter } from '../users/user.routes.js';

/**
 * /admin — every route requires authentication AND an explicit server-side
 * admin grant (ADMIN_TELEGRAM_IDS). Feature modules own their admin handlers;
 * this module only composes them behind the guard.
 */
export function createAdminRouter({ authenticate, requireAdmin, storeService, adminTelegramIds, writeLimiter }) {
  const router = Router();
  router.use(authenticate, requireAdmin, writeLimiter);
  router.use('/categories', createAdminCategoryRouter());
  router.use('/stores', createAdminStoreRouter({ storeService }));
  router.use('/users', createAdminUserRouter({ adminTelegramIds }));
  return router;
}
