import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AppError } from '../../utils/app-error.js';

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * POST /telegram/webhook — receives bot updates from Telegram.
 * Telegram proves itself with the secret registered via setWebhook
 * (header X-Telegram-Bot-Api-Secret-Token); anything else gets 401.
 */
export function createTelegramWebhookRouter({ bot, secret, logger }) {
  const router = Router();
  router.post('/webhook', async (req, res) => {
    if (!safeEqual(req.get('x-telegram-bot-api-secret-token'), secret)) {
      throw AppError.unauthorized('Invalid webhook secret', 'WEBHOOK_UNAUTHORIZED');
    }
    const update = req.body;
    if (!update || typeof update !== 'object' || !Number.isSafeInteger(update.update_id)) {
      throw AppError.badRequest('Invalid Telegram update', undefined, 'INVALID_UPDATE');
    }
    try {
      await bot.handleUpdate(update);
    } catch (error) {
      // Answer 200 anyway: Telegram would otherwise redeliver the same failing update.
      logger.error('Webhook update failed', { updateId: update.update_id, message: error.message });
    }
    res.status(200).json({ success: true });
  });
  return router;
}
