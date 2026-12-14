import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import * as controller from './order.controller.js';
import {
  cancelOrderBodySchema,
  createOrderBodySchema,
  listMyOrdersQuerySchema,
  orderIdParamsSchema,
  requireIdempotencyKey,
  sellerListOrdersQuerySchema,
  updateOrderStatusBodySchema,
} from './order.validation.js';

/** Customer: /orders (authenticate applied by the caller). */
export function createOrderRouter() {
  const router = Router();
  router.post('/', requireIdempotencyKey, validate({ body: createOrderBodySchema }), controller.createOrder);
  router.get('/', validate({ query: listMyOrdersQuerySchema }), controller.listMyOrders);
  router.get('/:orderId', validate({ params: orderIdParamsSchema }), controller.getMyOrder);
  router.post(
    '/:orderId/cancel',
    validate({ params: orderIdParamsSchema, body: cancelOrderBodySchema }),
    controller.cancelMyOrder,
  );
  return router;
}

/** Seller: /seller/orders */
export function createSellerOrderRouter() {
  const router = Router();
  router.get('/', validate({ query: sellerListOrdersQuerySchema }), controller.listSellerOrders);
  router.get('/:orderId', validate({ params: orderIdParamsSchema }), controller.getSellerOrder);
  router.patch(
    '/:orderId/status',
    validate({ params: orderIdParamsSchema, body: updateOrderStatusBodySchema }),
    controller.updateSellerOrderStatus,
  );
  return router;
}
