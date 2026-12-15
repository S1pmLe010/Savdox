import { afterEach, describe, expect, it, vi } from 'vitest';
import { discountPercent, formatDateTime, formatMoney } from '../src/lib/format.js';
import { customerCanCancel, newIdempotencyKey, orderSteps, sellerNextStatuses } from '../src/lib/orders.js';
import { ApiError, api, apiRequest } from '../src/lib/api.js';
import { messages } from '../src/i18n/messages.js';
import { translate } from '../src/i18n/I18nProvider.jsx';

describe('format', () => {
  it('formats UZS amounts with plain spaces', () => {
    expect(formatMoney(250000)).toBe("250 000 so'm");
    expect(formatMoney(1500, 'ru')).toBe('1 500 сум');
    expect(formatMoney(null)).toBe('');
  });
  it('formats dates in both languages', () => {
    const d = new Date(2026, 0, 5, 9, 7);
    expect(formatDateTime(d, 'uz')).toBe('5 yan 2026, 09:07');
    expect(formatDateTime(d, 'ru')).toBe('5 янв 2026, 09:07');
  });
  it('computes discount only when oldPrice is higher', () => {
    expect(discountPercent(75, 100)).toBe(25);
    expect(discountPercent(100, 100)).toBe(0);
    expect(discountPercent(100, null)).toBe(0);
  });
});

describe('order helpers', () => {
  it('mirrors the server status machine for seller actions', () => {
    expect(sellerNextStatuses({ status: 'pending' })).toEqual(['confirmed', 'cancelled']);
    expect(sellerNextStatuses({ status: 'preparing', deliveryMethod: 'pickup' })).toEqual(['ready_for_pickup', 'cancelled']);
    expect(sellerNextStatuses({ status: 'preparing', deliveryMethod: 'seller_delivery' })).toEqual(['delivering', 'cancelled']);
    expect(sellerNextStatuses({ status: 'delivering' })).toEqual(['completed']);
    expect(sellerNextStatuses({ status: 'completed' })).toEqual([]);
    expect(sellerNextStatuses({ status: 'cancelled' })).toEqual([]);
  });
  it('lets customers cancel only pending orders', () => {
    expect(customerCanCancel({ status: 'pending' })).toBe(true);
    expect(customerCanCancel({ status: 'confirmed' })).toBe(false);
  });
  it('builds progress steps per delivery method', () => {
    expect(orderSteps('pickup')).toContain('ready_for_pickup');
    expect(orderSteps('seller_delivery')).toContain('delivering');
  });
  it('creates unique idempotency keys within the API length limits', () => {
    const a = newIdempotencyKey();
    const b = newIdempotencyKey();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.length).toBeLessThanOrEqual(100);
  });
});

describe('i18n', () => {
  it('uz and ru dictionaries have identical keys', () => {
    expect(Object.keys(messages.ru).sort()).toEqual(Object.keys(messages.uz).sort());
  });
  it('has no empty translations', () => {
    for (const lang of ['uz', 'ru']) {
      for (const [key, value] of Object.entries(messages[lang])) expect(value, `${lang}:${key}`).toBeTruthy();
    }
  });
  it('interpolates variables and falls back to the key', () => {
    expect(translate('uz', 'cart.unavailable.INSUFFICIENT_STOCK', { stock: 3 })).toBe('Faqat 3 dona qoldi');
    expect(translate('ru', 'no.such.key')).toBe('no.such.key');
  });
});

describe('api client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.Telegram;
  });

  const mockFetch = (status, json) => {
    const fn = vi.fn(async () => ({ ok: status < 400, status, headers: new Headers(), json: async () => json }));
    vi.stubGlobal('fetch', fn);
    return fn;
  };

  it('sends the Telegram initData header and unwraps data/meta', async () => {
    window.Telegram = { WebApp: { initData: 'query_id=1&hash=abc' } };
    const fetch = mockFetch(200, { success: true, data: { items: [1] }, meta: { page: 1 } });
    const result = await apiRequest('/stores', { query: { page: 2, q: '', categoryId: undefined } });
    expect(result.data).toEqual({ items: [1] });
    expect(result.meta).toEqual({ page: 1 });
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/v1\/stores\?page=2$/);
    expect(init.headers.Authorization).toBe('tma query_id=1&hash=abc');
  });

  it('serialises JSON bodies', async () => {
    const fetch = mockFetch(201, { success: true, data: { ok: 1 } });
    await api('/cart/items', { method: 'POST', body: { productId: 'x', quantity: 2 } });
    const [, init] = fetch.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ productId: 'x', quantity: 2 });
    expect(init.headers.Authorization).toBeUndefined();
  });

  it('throws ApiError with the server error code', async () => {
    mockFetch(409, { success: false, error: { code: 'CART_STORE_CONFLICT', message: 'conflict', details: { a: 1 } } });
    const error = await api('/cart/items', { method: 'POST', body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.code).toBe('CART_STORE_CONFLICT');
    expect(error.details).toEqual({ a: 1 });
  });

  it('maps fetch failures to NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const error = await api('/health').catch((e) => e);
    expect(error.code).toBe('NETWORK_ERROR');
  });
});

describe('deep links', async () => {
  const { routeForStartParam, storeShareLink } = await import('../src/lib/deepLinks.js');
  it('maps known start_param values to routes', () => {
    expect(routeForStartParam('s_gullar-olami')).toBe('/stores/gullar-olami');
    expect(routeForStartParam('p_65a1b2c3d4e5f6a7b8c9d0e1')).toBe('/products/65a1b2c3d4e5f6a7b8c9d0e1');
    expect(routeForStartParam('o_65a1b2c3d4e5f6a7b8c9d0e1')).toBe('/orders/65a1b2c3d4e5f6a7b8c9d0e1');
  });
  it('ignores unknown or malformed values', () => {
    for (const bad of [null, undefined, '', 'x_1', 's_../admin', 'p_123', 's_Gullar', 'o_65a1b2c3d4e5f6a7b8c9d0e1/../x']) {
      expect(routeForStartParam(bad)).toBe(null);
    }
  });
  it('builds share links only from a valid t.me app link', () => {
    expect(storeShareLink('gullar', 'https://t.me/savdox_bot/app')).toBe('https://t.me/savdox_bot/app?startapp=s_gullar');
    expect(storeShareLink('gullar', 'https://evil.example/app')).toBe(null);
    expect(storeShareLink('gullar', undefined)).toBe(null);
  });
});
