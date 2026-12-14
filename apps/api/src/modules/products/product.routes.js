import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { createProductController } from './product.controller.js';
import {
  createProductBodySchema,
  productIdParamsSchema,
  productImageParamsSchema,
  publicListProductsQuerySchema,
  sellerListProductsQuerySchema,
  updateProductBodySchema,
} from './product.validation.js';

/** Public: /products */
export function createProductRouter({ productService }) {
  const router = Router();
  const controller = createProductController(productService);
  router.get('/', validate({ query: publicListProductsQuerySchema }), controller.list);
  router.get('/:productId', validate({ params: productIdParamsSchema }), controller.get);
  return router;
}

/** Seller: /seller/products */
export function createSellerProductRouter({ productService, imageUpload, uploadLimiter }) {
  const router = Router();
  const controller = createProductController(productService);
  router.post('/', validate({ body: createProductBodySchema }), controller.create);
  router.get('/', validate({ query: sellerListProductsQuerySchema }), controller.listOwn);
  router.get('/:productId', validate({ params: productIdParamsSchema }), controller.getOwn);
  router.patch(
    '/:productId',
    validate({ params: productIdParamsSchema, body: updateProductBodySchema }),
    controller.updateOwn,
  );
  router.post(
    '/:productId/images',
    uploadLimiter,
    validate({ params: productIdParamsSchema }),
    ...imageUpload,
    controller.addImage,
  );
  router.delete('/:productId/images/:imageId', validate({ params: productImageParamsSchema }), controller.removeImage);
  return router;
}
