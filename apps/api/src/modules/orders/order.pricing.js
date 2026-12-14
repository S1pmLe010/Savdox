/**
 * Server-side order pricing. All amounts are integers in UZS.
 * Inputs come from the database only — never from the client.
 */

/**
 * @param {{ deliveryMethod: string, subtotal: number,
 *           delivery: { sellerDelivery?: { enabled: boolean, fee?: number, freeFrom?: number } } }} args
 */
export function calculateDeliveryFee({ deliveryMethod, subtotal, delivery }) {
  if (deliveryMethod !== 'seller_delivery') return 0;
  const fee = delivery?.sellerDelivery?.fee ?? 0;
  const freeFrom = delivery?.sellerDelivery?.freeFrom;
  if (freeFrom !== undefined && freeFrom !== null && subtotal >= freeFrom) return 0;
  return fee;
}

/**
 * @param {Array<{ unitPrice: number, quantity: number }>} lines
 */
export function calculateTotals(lines, { deliveryMethod, delivery }) {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const deliveryFee = calculateDeliveryFee({ deliveryMethod, subtotal, delivery });
  return { subtotal, deliveryFee, total: subtotal + deliveryFee };
}

export function isDeliveryMethodEnabled(delivery, deliveryMethod) {
  if (deliveryMethod === 'seller_delivery') return Boolean(delivery?.sellerDelivery?.enabled);
  if (deliveryMethod === 'pickup') return Boolean(delivery?.pickup?.enabled);
  return false;
}
