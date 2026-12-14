import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { createStoreController } from './store.controller.js';
import {
  adminListStoresQuerySchema,
  createStoreBodySchema,
  listStoresQuerySchema,
  storeIdParamsSchema,
  storeSlugParamsSchema,
  updateStoreBodySchema,
  updateStoreStatusBodySchema,
} from './store.validation.js';

/** Public: /stores */
export function createStoreRouter({ storeService }) {
  const router = Router();
  const controller = createStoreController(storeService);
  router.get('/', validate({ query: listStoresQuerySchema }), controller.list);
  router.get('/:slug', validate({ params: storeSlugParamsSchema }), controller.getBySlug);
  return router;
}

/** Seller: /seller/stores (authenticate + write limiter applied by the caller). */
export function createSellerStoreRouter({ storeService, imageUpload, uploadLimiter }) {
  const router = Router();
  const controller = createStoreController(storeService);
  router.post('/', validate({ body: createStoreBodySchema }), controller.create);
  router.get('/', controller.listOwn);
  router.get('/:storeId', validate({ params: storeIdParamsSchema }), controller.getOwn);
  router.patch('/:storeId', validate({ params: storeIdParamsSchema, body: updateStoreBodySchema }), controller.updateOwn);
  router.put('/:storeId/logo', uploadLimiter, validate({ params: storeIdParamsSchema }), ...imageUpload, controller.uploadLogo);
  return router;
}

/** Admin: /admin/stores */
export function createAdminStoreRouter({ storeService }) {
  const router = Router();
  const controller = createStoreController(storeService);
  router.get('/', validate({ query: adminListStoresQuerySchema }), controller.adminList);
  router.patch(
    '/:storeId/status',
    validate({ params: storeIdParamsSchema, body: updateStoreStatusBodySchema }),
    controller.adminSetStatus,
  );
  return router;
}
