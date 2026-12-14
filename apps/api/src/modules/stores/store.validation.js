import { z } from 'zod';
import {
  moneySchema,
  objectIdSchema,
  paginationQuerySchema,
  phoneSchema,
  searchTextSchema,
  slugSchema,
} from '../../utils/schemas.js';
import { STORE_STATUSES } from './store.model.js';

const addressSchema = z.object({
  city: z.string().trim().min(2).max(80),
  district: z.string().trim().max(80).optional(),
  street: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(200).optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
});

const deliverySchema = z
  .object({
    sellerDelivery: z.object({
      enabled: z.boolean(),
      fee: moneySchema.default(0),
      freeFrom: moneySchema.optional(),
      note: z.string().trim().max(300).optional(),
    }),
    pickup: z.object({ enabled: z.boolean() }),
  })
  .refine((d) => d.sellerDelivery.enabled || d.pickup.enabled, {
    message: 'At least one of seller delivery or pickup must be enabled',
  });

const storeFields = {
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(2000).optional(),
  phone: phoneSchema,
  categoryIds: z.array(objectIdSchema).min(1).max(5),
  address: addressSchema,
  delivery: deliverySchema,
};

// ownerId, slug, status and logo are intentionally NOT accepted from clients.
export const createStoreBodySchema = z.object(storeFields);

export const updateStoreBodySchema = z
  .object(storeFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'At least one field must be provided');

export const storeIdParamsSchema = z.object({ storeId: objectIdSchema });
export const storeSlugParamsSchema = z.object({ slug: slugSchema });

export const listStoresQuerySchema = paginationQuerySchema.extend({
  q: searchTextSchema.optional(),
  categoryId: objectIdSchema.optional(),
});

export const adminListStoresQuerySchema = paginationQuerySchema.extend({
  status: z.enum(STORE_STATUSES).optional(),
  q: searchTextSchema.optional(),
});

export const updateStoreStatusBodySchema = z
  .object({
    status: z.enum(STORE_STATUSES),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((body) => body.status !== 'suspended' || body.reason, {
    message: 'A reason is required when suspending a store',
    path: ['reason'],
  });
