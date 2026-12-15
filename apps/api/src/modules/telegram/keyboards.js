import { sellerForwardStatuses } from '../orders/order.status.js';
import { t } from './texts.js';

/** callback_data for a seller action: "o:<orderId>:<status>" (max 64 bytes). */
export const ORDER_ACTION_PATTERN = /^o:([a-f0-9]{24}):([a-z_]{3,20})$/;
export const orderActionData = (orderId, status) => `o:${orderId}:${status}`;

/** A Mini App button opening a hash route, or null when MINI_APP_URL is not configured. */
export function miniAppButton(miniAppUrl, text, route = '/') {
  if (!miniAppUrl) return null;
  const url = new URL(miniAppUrl);
  url.hash = route;
  return { text, web_app: { url: url.toString() } };
}

const rows = (...items) => items.filter(Boolean).map((item) => (Array.isArray(item) ? item : [item]));

export function inlineKeyboard(...items) {
  const inline_keyboard = rows(...items).filter((row) => row.length > 0);
  return inline_keyboard.length > 0 ? { inline_keyboard } : undefined;
}

/** Seller keyboard for an order: valid next actions + open in Mini App. */
export function sellerOrderKeyboard(lang, order, miniAppUrl) {
  const actions = sellerForwardStatuses(order).map((status) => ({
    text: t(lang, `action.${status}`),
    callback_data: orderActionData(order.id, status),
  }));
  return inlineKeyboard(actions, miniAppButton(miniAppUrl, t(lang, 'action.open'), `/seller/orders/${order.id}`));
}
