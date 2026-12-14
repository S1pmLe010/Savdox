import { z } from 'zod';
import { moneySchema, objectIdSchema, paginationQuerySchema, searchTextSchema } from '../../utils/schemas.js';
import { PRODUCT_STATUSES } from './product.model.js';

const attributeSchema = z.object({
  name: z.string().trim().min(1).max(50),
  value: z.string().trim().min(1).max(200),
});

const productFields = {
  categoryId: objectIdSchema,
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).optional(),
  price: moneySchema,
  oldPrice: moneySchema.nullable().optional(),
  stock: z.number().int().min(0).max(1_000_000),
  attributes: z.array(attributeSchema).max(30).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
};

// images are managed only through the upload endpoints.
export const createProductBodySchema = z.object({ storeId: objectIdSchema, ...productFields });

export const updateProductBodySchema = z
  .object(productFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'At least one field must be provided');

export const productIdParamsSchema = z.object({ productId: objectIdSchema });
export const productImageParamsSchema = z.object({ productId: objectIdSchema, imageId: objectIdSchema });

export const sellerListProductsQuerySchema = paginationQuerySchema.extend({
  storeId: objectIdSchema,
  status: z.enum(PRODUCT_STATUSES).optional(),
  q: searchTextSchema.optional(),
});

export const PRODUCT_SORTS = ['newest', 'price_asc', 'price_desc', 'relevance'];

export const publicListProductsQuerySchema = paginationQuerySchema
  .extend({
    q: searchTextSchema.optional(),
    categoryId: objectIdSchema.optional(),
    storeSlug: z.string().trim().min(1).max(120).optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    inStock: z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1').optional(),
    sort: z.enum(PRODUCT_SORTS).optional(),
  })
  .refine((q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice, {
    message: 'minPrice must not exceed maxPrice',
    path: ['minPrice'],
  })
  .refine((q) => q.sort !== 'relevance' || q.q, { message: 'sort=relevance requires q', path: ['sort'] });
