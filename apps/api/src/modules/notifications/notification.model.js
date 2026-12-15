import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = ['order_created', 'order_status', 'order_cancelled_by_customer', 'store_status'];
export const NOTIFICATION_STATUSES = ['pending', 'sending', 'sent', 'failed', 'expired'];

/**
 * Transactional outbox for Telegram messages.
 *
 * Rows are inserted in the SAME MongoDB transaction as the business change
 * (order placed, status changed, cancelled), so a notification exists if and
 * only if the change was committed. A worker delivers them asynchronously with
 * retries; the HTTP request never waits for Telegram.
 */
const notificationSchema = new mongoose.Schema(
  {
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    /** Recipient chat (a private chat id equals the Telegram user id). */
    chatId: { type: Number, required: true },
    /** Snapshot needed to render the message; rendered at send time in the recipient's language. */
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    /** Prevents the same event from being queued twice. */
    dedupeKey: { type: String, required: true, maxlength: 200 },

    status: { type: String, enum: NOTIFICATION_STATUSES, default: 'pending' },
    attempts: { type: Number, default: 0, min: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    /** Lease while a worker sends it; an expired lease can be reclaimed after a crash. */
    lockedUntil: { type: Date },
    lastError: { type: String, maxlength: 500 },
    sentAt: { type: Date },
    telegramMessageId: { type: Number },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

notificationSchema.index({ dedupeKey: 1 }, { unique: true });
notificationSchema.index({ status: 1, nextAttemptAt: 1 });
notificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = mongoose.models.Notification ?? mongoose.model('Notification', notificationSchema);
