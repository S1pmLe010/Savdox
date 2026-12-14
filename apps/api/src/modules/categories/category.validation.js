import { z } from 'zod';
import { objectIdSchema, slugSchema, queryBooleanSchema } from '../../utils/schemas.js';

const base = {
  name: z.string().trim().min(2).max(100),
  slug: slugSchema,
  parentId: objectIdSchema.nullable(),
  icon: z.string().trim().max(200),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(-10_000).max(10_000),
};

export const createCategoryBodySchema = z.object({
  name: base.name,
  slug: base.slug.optional(),
  parentId: base.parentId.optional(),
  icon: base.icon.optional(),
  isActive: base.isActive.optional(),
  sortOrder: base.sortOrder.optional(),
});

export const updateCategoryBodySchema = z
  .object(base)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'At least one field must be provided');

export const categoryIdParamsSchema = z.object({ categoryId: objectIdSchema });
export const categorySlugParamsSchema = z.object({ slug: slugSchema });
export const listCategoriesQuerySchema = z.object({ tree: queryBooleanSchema.optional() });
