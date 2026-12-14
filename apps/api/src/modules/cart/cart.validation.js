import { z } from 'zod';
import { objectIdSchema } from '../../utils/schemas.js';
import { MAX_ITEM_QUANTITY } from './cart.model.js';

const quantitySchema = z.number().int().min(1).max(MAX_ITEM_QUANTITY);

export const addCartItemBodySchema = z.object({
  productId: objectIdSchema,
  quantity: quantitySchema.default(1),
  /** Explicit consent to empty a cart that holds another store's products. */
  replaceCart: z.boolean().default(false),
});

export const updateCartItemBodySchema = z.object({ quantity: quantitySchema });
export const cartItemParamsSchema = z.object({ productId: objectIdSchema });
