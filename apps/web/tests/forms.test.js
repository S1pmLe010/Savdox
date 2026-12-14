import { describe, expect, it } from 'vitest';
import { estimateDeliveryFee } from '../src/pages/CheckoutPage.jsx';
import { toStorePayload } from '../src/pages/seller/StoreFormPage.jsx';
import { toProductPayload } from '../src/pages/seller/ProductFormPage.jsx';

describe('estimateDeliveryFee (display only; server recalculates)', () => {
  const delivery = { sellerDelivery: { enabled: true, fee: 15000, freeFrom: 200000 }, pickup: { enabled: true } };
  it('charges the fee below the free threshold', () => {
    expect(estimateDeliveryFee(delivery, 'seller_delivery', 100000)).toBe(15000);
  });
  it('is free at or above the threshold, and for pickup', () => {
    expect(estimateDeliveryFee(delivery, 'seller_delivery', 200000)).toBe(0);
    expect(estimateDeliveryFee(delivery, 'pickup', 1)).toBe(0);
  });
  it('treats freeFrom = 0 like the server does', () => {
    expect(estimateDeliveryFee({ sellerDelivery: { enabled: true, fee: 5000, freeFrom: 0 } }, 'seller_delivery', 10)).toBe(0);
  });
});

describe('form payload mapping', () => {
  it('builds a store payload without empty optionals', () => {
    const payload = toStorePayload({
      name: '  Gullar  ',
      description: '',
      phone: '+998 (90) 123-45-67',
      categoryIds: ['a'],
      address: { city: 'Toshkent', district: ' ', street: 'Amir Temur 1', landmark: '' },
      delivery: { sellerDelivery: { enabled: true, fee: '15000', freeFrom: '', note: '' }, pickup: { enabled: false } },
    });
    expect(payload).toEqual({
      name: 'Gullar',
      description: undefined,
      phone: '+998901234567',
      categoryIds: ['a'],
      address: { city: 'Toshkent', district: undefined, street: 'Amir Temur 1', landmark: undefined },
      delivery: { sellerDelivery: { enabled: true, fee: 15000, freeFrom: undefined, note: undefined }, pickup: { enabled: false } },
    });
  });

  it('builds a product payload with integer money and trimmed attributes', () => {
    const payload = toProductPayload({
      name: ' Atirgul ',
      description: '',
      categoryId: 'c1',
      price: '50000',
      oldPrice: '',
      stock: '7',
      status: 'active',
      attributes: [{ name: ' Rang ', value: ' qizil ' }, { name: '', value: 'x' }],
    });
    expect(payload).toEqual({
      name: 'Atirgul',
      description: undefined,
      categoryId: 'c1',
      price: 50000,
      oldPrice: null,
      stock: 7,
      status: 'active',
      attributes: [{ name: 'Rang', value: 'qizil' }],
    });
  });
});
