import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canCustomerCancel, checkSellerTransition, isFinalStatus } from '../../src/modules/orders/order.status.js';
import { calculateDeliveryFee, calculateTotals, isDeliveryMethodEnabled } from '../../src/modules/orders/order.pricing.js';
import { generateOrderNumber } from '../../src/modules/orders/order.number.js';

describe('order status machine', () => {
  const ok = (from, to, deliveryMethod = 'seller_delivery') => checkSellerTransition({ from, to, deliveryMethod }).ok;

  it('allows the normal seller flows', () => {
    assert.ok(ok('pending', 'confirmed'));
    assert.ok(ok('confirmed', 'preparing'));
    assert.ok(ok('preparing', 'delivering', 'seller_delivery'));
    assert.ok(ok('delivering', 'completed'));
    assert.ok(ok('preparing', 'ready_for_pickup', 'pickup'));
    assert.ok(ok('ready_for_pickup', 'completed', 'pickup'));
  });

  it('allows seller cancellation only before the hand-over stage', () => {
    for (const from of ['pending', 'confirmed', 'preparing']) assert.ok(ok(from, 'cancelled'));
    for (const from of ['delivering', 'ready_for_pickup', 'completed', 'cancelled']) assert.ok(!ok(from, 'cancelled'));
  });

  it('rejects skipped, backward and terminal transitions', () => {
    assert.ok(!ok('pending', 'completed'));
    assert.ok(!ok('pending', 'preparing'));
    assert.ok(!ok('preparing', 'confirmed'));
    assert.ok(!ok('completed', 'pending'));
    assert.ok(!ok('cancelled', 'confirmed'));
    assert.ok(!ok('pending', 'bogus'));
  });

  it('matches the hand-over status to the delivery method', () => {
    assert.ok(!ok('preparing', 'delivering', 'pickup'));
    assert.ok(!ok('preparing', 'ready_for_pickup', 'seller_delivery'));
  });

  it('lets customers cancel only pending orders', () => {
    assert.ok(canCustomerCancel('pending'));
    for (const s of ['confirmed', 'preparing', 'delivering', 'ready_for_pickup', 'completed', 'cancelled']) {
      assert.ok(!canCustomerCancel(s));
    }
    assert.ok(isFinalStatus('completed') && isFinalStatus('cancelled') && !isFinalStatus('pending'));
  });
});

describe('order pricing', () => {
  const delivery = { sellerDelivery: { enabled: true, fee: 15000, freeFrom: 300000 }, pickup: { enabled: true } };

  it('charges the delivery fee below the free-delivery threshold', () => {
    assert.equal(calculateDeliveryFee({ deliveryMethod: 'seller_delivery', subtotal: 299999, delivery }), 15000);
    assert.equal(calculateDeliveryFee({ deliveryMethod: 'seller_delivery', subtotal: 300000, delivery }), 0);
    assert.equal(calculateDeliveryFee({ deliveryMethod: 'pickup', subtotal: 1, delivery }), 0);
    const noThreshold = { sellerDelivery: { enabled: true, fee: 10000 } };
    assert.equal(calculateDeliveryFee({ deliveryMethod: 'seller_delivery', subtotal: 10 ** 9, delivery: noThreshold }), 10000);
  });

  it('computes integer totals', () => {
    const totals = calculateTotals(
      [{ unitPrice: 250000, quantity: 1 }, { unitPrice: 20000, quantity: 2 }],
      { deliveryMethod: 'seller_delivery', delivery },
    );
    assert.deepEqual(totals, { subtotal: 290000, deliveryFee: 15000, total: 305000 });
  });

  it('checks which delivery methods a store offers', () => {
    assert.ok(isDeliveryMethodEnabled(delivery, 'pickup'));
    assert.ok(!isDeliveryMethodEnabled({ sellerDelivery: { enabled: false }, pickup: { enabled: true } }, 'seller_delivery'));
    assert.ok(!isDeliveryMethodEnabled(delivery, 'drone'));
  });
});

describe('order numbers', () => {
  it('have a readable, date-prefixed format', () => {
    const number = generateOrderNumber(new Date('2026-12-14T10:00:00Z'));
    assert.match(number, /^SVD-261214-[2-9A-HJ-NP-Z]{6}$/);
    const many = new Set(Array.from({ length: 1000 }, () => generateOrderNumber()));
    assert.ok(many.size > 990);
  });
});
