import { z } from 'zod';
import { MAX_INIT_DATA_LENGTH } from './telegram-init-data.js';

export const telegramLoginBodySchema = z.object({
  initData: z
    .string({ error: 'initData is required' })
    .trim()
    .min(1, 'initData is required')
    .max(MAX_INIT_DATA_LENGTH, 'initData is too long'),
});
