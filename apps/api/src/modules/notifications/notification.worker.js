import { Notification } from './notification.model.js';
import { renderNotification } from './notification.service.js';
import { User } from '../users/user.model.js';
import { pickLanguage } from '../telegram/texts.js';

const LEASE_MS = 60_000;
const MAX_ATTEMPTS = 6;
const BACKOFF_BASE_MS = 5_000;
const BACKOFF_MAX_MS = 15 * 60_000;

/** Telegram allows ~30 messages/second per bot; stay well below. */
const DEFAULT_MIN_INTERVAL_MS = 50;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Classifies a Bot API error.
 * - permanent: the message can never be delivered (user blocked the bot,
 *   never started it, invalid markup) -> mark failed, do not retry.
 * - retryAfterMs: Telegram asked us to slow down (429).
 * - otherwise transient (network, 5xx, misconfigured token) -> retry with backoff.
 */
export function classifyTelegramError(error) {
  const code = error?.response?.error_code ?? (typeof error?.code === 'number' ? error.code : undefined);
  const description = String(error?.response?.description ?? error?.description ?? error?.message ?? 'Unknown error').slice(0, 300);
  if (code === 429) {
    const retryAfter = Number(error?.response?.parameters?.retry_after ?? 5);
    return { permanent: false, retryAfterMs: Math.max(1, retryAfter) * 1000, description: `429 ${description}` };
  }
  if (code === 403 || code === 400) return { permanent: true, description: `${code} ${description}` };
  return { permanent: false, description: code ? `${code} ${description}` : description };
}

export function backoffMs(attempts) {
  return Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1), BACKOFF_MAX_MS);
}

/**
 * Delivers queued notifications through the Bot API.
 *
 * Several API processes can run workers at the same time: a notification is
 * claimed atomically (findOneAndUpdate) with a lease, so each one is sent by
 * one worker; a lease left by a crashed process expires and is reclaimed.
 * Delivery is at-least-once: a crash between Telegram accepting the message
 * and the "sent" update can, rarely, produce a duplicate message.
 *
 * @param {{ telegram: { sendMessage: Function }, miniAppUrl?: string, maxAgeSeconds: number,
 *           pollIntervalMs: number, logger: object, minIntervalMs?: number, now?: () => Date }} options
 */
export function createNotificationWorker({
  telegram,
  miniAppUrl,
  maxAgeSeconds,
  pollIntervalMs,
  logger,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  now = () => new Date(),
}) {
  let timer = null;
  let running = null;
  let stopped = true;
  let wakeRequested = false;

  async function claimNext() {
    const at = now();
    return Notification.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', nextAttemptAt: { $lte: at } },
          { status: 'sending', lockedUntil: { $lte: at } },
        ],
      },
      { $set: { status: 'sending', lockedUntil: new Date(at.getTime() + LEASE_MS) }, $inc: { attempts: 1 } },
      { sort: { nextAttemptAt: 1, _id: 1 }, returnDocument: 'after' },
    );
  }

  const finish = (notification, update) =>
    Notification.updateOne({ _id: notification._id, status: 'sending' }, { $unset: { lockedUntil: '' }, ...update });

  async function deliver(notification) {
    const at = now();
    if (at.getTime() - notification.createdAt.getTime() > maxAgeSeconds * 1000) {
      await finish(notification, { $set: { status: 'expired', lastError: 'Too old to send' } });
      return 'expired';
    }

    const user = await User.findById(notification.userId, { languageCode: 1 }).lean();
    if (!user) {
      await finish(notification, { $set: { status: 'failed', lastError: 'Recipient not found' } });
      return 'failed';
    }

    let message;
    try {
      message = renderNotification(notification, { lang: pickLanguage(user.languageCode), miniAppUrl });
    } catch (error) {
      await finish(notification, { $set: { status: 'failed', lastError: `Render error: ${error.message}`.slice(0, 500) } });
      return 'failed';
    }

    try {
      const sent = await telegram.sendMessage(notification.chatId, message.text, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(message.reply_markup && { reply_markup: message.reply_markup }),
      });
      await finish(notification, { $set: { status: 'sent', sentAt: now(), telegramMessageId: sent?.message_id } });
      return 'sent';
    } catch (error) {
      const { permanent, retryAfterMs, description } = classifyTelegramError(error);
      if (permanent || notification.attempts >= MAX_ATTEMPTS) {
        await finish(notification, { $set: { status: 'failed', lastError: description } });
        logger.warn('Notification not delivered', { notificationId: notification._id.toString(), error: description });
        return 'failed';
      }
      const delay = retryAfterMs ?? backoffMs(notification.attempts);
      await finish(notification, {
        $set: { status: 'pending', lastError: description, nextAttemptAt: new Date(now().getTime() + delay) },
      });
      return 'retry';
    }
  }

  /** Sends up to `limit` due notifications. Returns counts per outcome. */
  async function processBatch(limit = 25) {
    const counts = { sent: 0, failed: 0, retry: 0, expired: 0 };
    for (let i = 0; i < limit; i += 1) {
      const notification = await claimNext();
      if (!notification) break;
      counts[await deliver(notification)] += 1;
      if (minIntervalMs > 0) await sleep(minIntervalMs);
    }
    return counts;
  }

  async function tick() {
    timer = null;
    do {
      wakeRequested = false;
      try {
        running = processBatch();
        await running;
      } catch (error) {
        logger.error('Notification worker error', { message: error.message });
      } finally {
        running = null;
      }
    } while (wakeRequested && !stopped);
    if (!stopped) timer = setTimeout(tick, pollIntervalMs);
  }

  return {
    processBatch,
    start() {
      if (!stopped) return;
      stopped = false;
      timer = setTimeout(tick, 0);
    },
    /** Asks for an immediate run (e.g. right after an order was committed). */
    wake() {
      if (stopped) return;
      if (running) wakeRequested = true;
      else if (timer) {
        clearTimeout(timer);
        timer = setTimeout(tick, 0);
      }
    },
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      await running?.catch(() => {});
    },
  };
}
