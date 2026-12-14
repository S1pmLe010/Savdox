import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import * as controller from './category.controller.js';
import {
  categoryIdParamsSchema,
  categorySlugParamsSchema,
  createCategoryBodySchema,
  listCategoriesQuerySchema,
  updateCategoryBodySchema,
} from './category.validation.js';

export function createCategoryRouter() {
  const router = Router();
  router.get('/', validate({ query: listCategoriesQuerySchema }), controller.listCategories);
  router.get('/:slug', validate({ params: categorySlugParamsSchema }), controller.getCategory);
  return router;
}

/** Mounted under /admin/categories (admin guard applied by the admin router). */
export function createAdminCategoryRouter() {
  const router = Router();
  router.get('/', controller.adminListCategories);
  router.post('/', validate({ body: createCategoryBodySchema }), controller.adminCreateCategory);
  router.patch(
    '/:categoryId',
    validate({ params: categoryIdParamsSchema, body: updateCategoryBodySchema }),
    controller.adminUpdateCategory,
  );
  return router;
}
