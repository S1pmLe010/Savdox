import { Notification } from './notification.model.js';
import { User } from '../users/user.model.js';
import { escapeHtml, formatMoney, t } from '../telegram/texts.js';
import { inlineKeyboard, miniAppButton, sellerOrderKeyboard } from '../telegram/keyboards.js';
import { logger } from '../../utils/logger.js';

const MAX_ITEM_LINES = 10;

function formatAddress(address) {
  if (!address) return null;
  return [address.city, address.district, address.street, address.landmark && `(${address.landmark})`].filter(Boolean).join(', ');
}

async function recipient(userId, session) {
  const user = await User.findById(userId, { telegramId: 1 }).session(session ?? null);
  return user ? { userId: user._id, chatId: user.telegramId } : null;
}

async function insert(session, { type, to, payload, dedupeKey }) {
  if (!to) return;
  // ordered insert inside the caller's transaction; a duplicate dedupeKey would
  // abort the transaction, so check first (the unique index is the backstop).
  const exists = await Notification.exists({ dedupeKey }).session(session ?? null);
  if (exists) return;
  await Notification.create([{ type, userId: to.userId, chatId: to.chatId, payload, dedupeKey }], session ? { session } : {});
}

// ------------------------------------------------------------ enqueue (called inside business transactions)

/** New order -> store owner. */
export async function enqueueOrderCreated(session, order, store) {
  await insert(session, {
    type: 'order_created',
    to: await recipient(store.ownerId, session),
    dedupeKey: `order_created:${order._id}`,
    payload: {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      storeName: order.store.name,
      status: order.status,
      deliveryMethod: order.deliveryMethod,
      items: order.items.map((item) => ({ name: item.name, quantity: item.quantity, lineTotal: item.lineTotal })),
      deliveryFee: order.deliveryFee,
      total: order.total,
      address: formatAddress(order.deliveryAddress),
      contactName: order.contact.name,
      contactPhone: order.contact.phone,
      customerNote: order.customerNote ?? null,
    },
  });
}

/** Status change by the seller -> customer. */
export async function enqueueOrderStatus(session, order, { reason } = {}) {
  await insert(session, {
    type: 'order_status',
    to: await recipient(order.customerId, session),
    dedupeKey: `order_status:${order._id}:${order.status}`,
    payload: {
      orderId: order._id.toString(),
      orderNumber: order.orderNumber,
      storeName: order.store.name,
      status: order.status,
      reason: reason ?? null,
    },
  });
}

/** Cancellation by the customer -> store owner. */
export async function enqueueOrderCancelledByCustomer(session, order, store, { reason } = {}) {
  await insert(session, {
    type: 'order_cancelled_by_customer',
    to: await recipient(store.ownerId, session),
    dedupeKey: `order_cancelled:${order._id}`,
    payload: { orderId: order._id.toString(), orderNumber: order.orderNumber, storeName: order.store.name, reason: reason ?? null },
  });
}

/**
 * Store moderation -> owner. Not transactional (moderation does not need a
 * replica set); a failure is logged and never fails the admin request.
 */
export async function enqueueStoreStatus(store) {
  try {
    await insert(null, {
      type: 'store_status',
      to: await recipient(store.ownerId),
      dedupeKey: `store_status:${store._id}:${store.status}:${store.updatedAt.getTime()}`,
      payload: { storeId: store._id.toString(), storeName: store.name, status: store.status, reason: store.statusReason ?? null },
    });
  } catch (error) {
    logger.error('Failed to queue store status notification', { storeId: store._id.toString(), message: error.message });
  }
}

// ------------------------------------------------------------ rendering (at send time)

/**
 * Builds the Telegram message for a notification in the recipient's language.
 * @returns {{ text: string, reply_markup?: object }}
 */
export function renderNotification(notification, { lang, miniAppUrl }) {
  const p = notification.payload;
  const money = (amount) => formatMoney(amount, lang);
  const lines = [];

  switch (notification.type) {
    case 'order_created': {
      lines.push(t(lang, 'n.newOrder', { number: escapeHtml(p.orderNumber), store: escapeHtml(p.storeName) }), '');
      for (const item of p.items.slice(0, MAX_ITEM_LINES)) {
        lines.push(`• ${t(lang, 'n.items', { name: escapeHtml(item.name), qty: item.quantity, total: money(item.lineTotal) })}`);
      }
      if (p.items.length > MAX_ITEM_LINES) lines.push(t(lang, 'n.moreItems', { count: p.items.length - MAX_ITEM_LINES }));
      if (p.deliveryFee > 0) lines.push(t(lang, 'n.deliveryFee', { fee: money(p.deliveryFee) }));
      lines.push(t(lang, 'n.total', { total: money(p.total) }), '');
      lines.push(t(lang, `n.method.${p.deliveryMethod}`));
      if (p.address) lines.push(`📍 ${escapeHtml(p.address)}`);
      lines.push(t(lang, 'n.customer', { name: escapeHtml(p.contactName), phone: escapeHtml(p.contactPhone) }));
      if (p.customerNote) lines.push(t(lang, 'n.note', { note: escapeHtml(p.customerNote) }));
      const keyboard = sellerOrderKeyboard(lang, { id: p.orderId, status: 'pending', deliveryMethod: p.deliveryMethod }, miniAppUrl);
      return { text: lines.join('\n'), reply_markup: keyboard };
    }
    case 'order_status': {
      lines.push(
        t(lang, 'n.statusChanged', {
          number: escapeHtml(p.orderNumber),
          store: escapeHtml(p.storeName),
          status: t(lang, `status.${p.status}`),
        }),
      );
      lines.push(t(lang, `n.statusHint.${p.status}`));
      if (p.reason) lines.push(t(lang, 'n.reason', { reason: escapeHtml(p.reason) }));
      return {
        text: lines.join('\n'),
        reply_markup: inlineKeyboard(miniAppButton(miniAppUrl, t(lang, 'action.open'), `/orders/${p.orderId}`)),
      };
    }
    case 'order_cancelled_by_customer': {
      lines.push(t(lang, 'n.cancelledByCustomer', { number: escapeHtml(p.orderNumber) }));
      if (p.reason) lines.push(t(lang, 'n.reason', { reason: escapeHtml(p.reason) }));
      return {
        text: lines.join('\n'),
        reply_markup: inlineKeyboard(miniAppButton(miniAppUrl, t(lang, 'action.open'), `/seller/orders/${p.orderId}`)),
      };
    }
    case 'store_status': {
      const key = { active: 'n.storeActive', suspended: 'n.storeSuspended', pending: 'n.storePending' }[p.status];
      lines.push(t(lang, key, { store: escapeHtml(p.storeName) }));
      if (p.status === 'suspended' && p.reason) lines.push(t(lang, 'n.reason', { reason: escapeHtml(p.reason) }));
      return {
        text: lines.join('\n'),
        reply_markup: inlineKeyboard(miniAppButton(miniAppUrl, t(lang, 'seller.open'), `/seller/stores/${p.storeId}`)),
      };
    }
    default:
      throw new Error(`Unknown notification type: ${notification.type}`);
  }
}

// ------------------------------------------------------------ wake-up signal

/** In-process signal so a running worker sends new notifications immediately. */
const listeners = new Set();
export function onNotificationsQueued(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
/** Call AFTER the transaction that queued notifications has committed. */
export function signalNotificationsQueued() {
  for (const listener of listeners) listener();
}
