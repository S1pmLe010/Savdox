import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import * as controller from './cart.controller.js';
import { addCartItemBodySchema, cartItemParamsSchema, updateCartItemBodySchema } from './cart.validation.js';

/** /cart — always the authenticated user's own cart (no cart id in URLs). */
export function createCartRouter() {
  const router = Router();
  router.get('/', controller.getCart);
  router.post('/items', validate({ body: addCartItemBodySchema }), controller.addItem);
  router.patch(
    '/items/:productId',
    validate({ params: cartItemParamsSchema, body: updateCartItemBodySchema }),
    controller.updateItem,
  );
  router.delete('/items/:productId', validate({ params: cartItemParamsSchema }), controller.removeItem);
  router.delete('/', controller.clearCart);
  return router;
}
