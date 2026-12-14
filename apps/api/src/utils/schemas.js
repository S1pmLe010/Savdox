import { z } from 'zod';

/** Shared Zod building blocks for request validation. */

export const objectIdSchema = z
  .string()
  .regex(/^[a-f0-9]{24}$/i, 'must be a valid id');

export const slugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a valid slug');

/** Money is stored as a non-negative integer amount in UZS (no fractions). */
export const moneySchema = z.number().int('must be an integer amount').min(0).max(1_000_000_000_000);

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{7,15}$/, 'must contain 7-15 digits with an optional leading +');

/** ?page=&limit= with safe bounds. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Query-string boolean ("true"/"false"/"1"/"0"). */
export const queryBooleanSchema = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

/** Search text: trimmed, bounded, never empty. */
export const searchTextSchema = z.string().trim().min(1).max(100);
