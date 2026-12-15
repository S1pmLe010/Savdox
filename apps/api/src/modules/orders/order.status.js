/**
 * Order status machine (single source of truth for allowed transitions).
 *
 *   pending ──► confirmed ──► preparing ──► delivering ───────► completed
 *      │            │             │     └─► ready_for_pickup ─► completed
 *      └────────────┴─────────────┴──► cancelled
 *
 * - delivering is only valid for seller_delivery orders,
 *   ready_for_pickup only for pickup orders.
 * - Customers may cancel only while the order is still `pending`.
 * - Sellers may cancel any order that is not yet out for delivery / ready /
 *   completed, and must give a reason.
 * - Cancelling restores stock; completing marks the cash payment as paid.
 */

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'delivering',
  'ready_for_pickup',
  'completed',
  'cancelled',
];

export const DELIVERY_METHODS = ['seller_delivery', 'pickup'];

const SELLER_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['delivering', 'ready_for_pickup', 'cancelled'],
  delivering: ['completed'],
  ready_for_pickup: ['completed'],
  completed: [],
  cancelled: [],
};

const CUSTOMER_CANCELLABLE = new Set(['pending']);

/**
 * @param {{ from: string, to: string, deliveryMethod: string }} args
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function checkSellerTransition({ from, to, deliveryMethod }) {
  if (!SELLER_TRANSITIONS[from]?.includes(to)) {
    return { ok: false, reason: `Cannot change order status from "${from}" to "${to}"` };
  }
  if (to === 'delivering' && deliveryMethod !== 'seller_delivery') {
    return { ok: false, reason: 'Only seller-delivery orders can be out for delivery' };
  }
  if (to === 'ready_for_pickup' && deliveryMethod !== 'pickup') {
    return { ok: false, reason: 'Only pickup orders can be ready for pickup' };
  }
  return { ok: true };
}

export function canCustomerCancel(status) {
  return CUSTOMER_CANCELLABLE.has(status);
}

export function isFinalStatus(status) {
  return status === 'completed' || status === 'cancelled';
}

/** Forward (non-cancel) statuses a seller can move this order to next. */
export function sellerForwardStatuses({ status, deliveryMethod }) {
  return (SELLER_TRANSITIONS[status] ?? []).filter(
    (to) => to !== 'cancelled' && checkSellerTransition({ from: status, to, deliveryMethod }).ok,
  );
}
