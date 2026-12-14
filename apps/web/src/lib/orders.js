/**
 * Which buttons a seller sees for an order. This mirrors the server's status
 * machine for UX only — the API enforces every transition itself.
 */
export function sellerNextStatuses(order) {
  switch (order.status) {
    case 'pending':
      return ['confirmed', 'cancelled'];
    case 'confirmed':
      return ['preparing', 'cancelled'];
    case 'preparing':
      return [order.deliveryMethod === 'pickup' ? 'ready_for_pickup' : 'delivering', 'cancelled'];
    case 'delivering':
    case 'ready_for_pickup':
      return ['completed'];
    default:
      return [];
  }
}

export const customerCanCancel = (order) => order.status === 'pending';

/** Ordered steps shown in the progress tracker for a delivery method. */
export function orderSteps(deliveryMethod) {
  return [
    'pending',
    'confirmed',
    'preparing',
    deliveryMethod === 'pickup' ? 'ready_for_pickup' : 'delivering',
    'completed',
  ];
}

/** New key per checkout attempt; reused for retries of the same attempt. */
export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
