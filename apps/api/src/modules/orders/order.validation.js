import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema, phoneSchema } from '../../utils/schemas.js';
import { AppError } from '../../utils/app-error.js';
import { DELIVERY_METHODS, ORDER_STATUSES } from './order.status.js';

const deliveryAddressSchema = z.object({
  city: z.string().trim().min(2).max(80),
  district: z.string().trim().max(80).optional(),
  street: z.string().trim().min(2).max(200),
  landmark: z.string().trim().max(200).optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
});

/**
 * Checkout body. Deliberately contains NO items, prices, totals or store:
 * everything is read from the server-side cart and the database.
 */
export const createOrderBodySchema = z
  .object({
    deliveryMethod: z.enum(DELIVERY_METHODS),
    deliveryAddress: deliveryAddressSchema.optional(),
    contactPhone: phoneSchema.optional(),
    customerNote: z.string().trim().max(500).optional(),
  })
  .refine((body) => body.deliveryMethod !== 'seller_delivery' || body.deliveryAddress, {
    message: 'deliveryAddress is required for seller delivery',
    path: ['deliveryAddress'],
  });

export const orderIdParamsSchema = z.object({ orderId: objectIdSchema });

export const listMyOrdersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
});

export const sellerListOrdersQuerySchema = paginationQuerySchema.extend({
  storeId: objectIdSchema,
  status: z.enum(ORDER_STATUSES).optional(),
});

export const cancelOrderBodySchema = z.object({ reason: z.string().trim().min(1).max(500).optional() });

export const updateOrderStatusBodySchema = z
  .object({
    status: z.enum(ORDER_STATUSES.filter((s) => s !== 'pending')),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((body) => body.status !== 'cancelled' || body.reason, {
    message: 'A reason is required when cancelling an order',
    path: ['reason'],
  });

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

/** Requires an `Idempotency-Key` header (8-100 chars: letters, digits, _ or -). */
export function requireIdempotencyKey(req, _res, next) {
  const key = req.get('idempotency-key');
  if (!key || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    return next(
      AppError.badRequest(
        'Idempotency-Key header is required (8-100 characters: letters, digits, "_" or "-"). Generate one per checkout attempt, e.g. a UUID.',
        undefined,
        'IDEMPOTENCY_KEY_REQUIRED',
      ),
    );
  }
  req.idempotencyKey = key;
  return next();
}
