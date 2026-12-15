import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TEXT_KEYS, escapeHtml, formatMoney, pickLanguage, t } from '../../src/modules/telegram/texts.js';
import { ORDER_ACTION_PATTERN, miniAppButton, orderActionData, sellerOrderKeyboard } from '../../src/modules/telegram/keyboards.js';
import { renderNotification } from '../../src/modules/notifications/notification.service.js';
import { backoffMs, classifyTelegramError } from '../../src/modules/notifications/notification.worker.js';
import { sellerForwardStatuses } from '../../src/modules/orders/order.status.js';
import { parseEnv } from '../../src/config/env.js';

const ORDER_ID = '65a1b2c3d4e5f6a7b8c9d0e1';
const APP = 'https://app.savdox.test';

describe('telegram texts', () => {
  it('uz and ru have the same keys', () => {
    assert.deepEqual([...TEXT_KEYS.ru].sort(), [...TEXT_KEYS.uz].sort());
  });
  it('escapes HTML in user content', () => {
    assert.equal(escapeHtml('<b>Tom & "Jerry"</b>'), '&lt;b&gt;Tom &amp; "Jerry"&lt;/b&gt;');
  });
  it('picks ru only for Russian, uz otherwise', () => {
    assert.equal(pickLanguage('ru'), 'ru');
    assert.equal(pickLanguage('ru-RU'), 'ru');
    assert.equal(pickLanguage('en'), 'uz');
    assert.equal(pickLanguage(undefined), 'uz');
  });
  it('formats money and interpolates', () => {
    assert.equal(formatMoney(1250000, 'uz'), "1 250 000 so'm");
    assert.equal(formatMoney(500, 'ru'), '500 сум');
    assert.equal(t('ru', 'cb.ok', { status: 'X' }), 'Статус обновлён: X');
  });
});

describe('keyboards', () => {
  it('callback data fits Telegram limits and round-trips', () => {
    const data = orderActionData(ORDER_ID, 'ready_for_pickup');
    assert.ok(Buffer.byteLength(data) <= 64);
    assert.deepEqual(ORDER_ACTION_PATTERN.exec(data).slice(1), [ORDER_ID, 'ready_for_pickup']);
    assert.equal(ORDER_ACTION_PATTERN.exec(`o:${ORDER_ID}:x; drop`), null);
  });
  it('builds Mini App buttons with hash routes, or none without MINI_APP_URL', () => {
    assert.deepEqual(miniAppButton(APP, 'Open', `/orders/${ORDER_ID}`), { text: 'Open', web_app: { url: `${APP}/#/orders/${ORDER_ID}` } });
    assert.equal(miniAppButton(undefined, 'Open', '/'), null);
  });
  it('offers only valid forward actions', () => {
    assert.deepEqual(sellerForwardStatuses({ status: 'pending', deliveryMethod: 'pickup' }), ['confirmed']);
    assert.deepEqual(sellerForwardStatuses({ status: 'preparing', deliveryMethod: 'pickup' }), ['ready_for_pickup']);
    assert.deepEqual(sellerForwardStatuses({ status: 'preparing', deliveryMethod: 'seller_delivery' }), ['delivering']);
    assert.deepEqual(sellerForwardStatuses({ status: 'completed', deliveryMethod: 'pickup' }), []);
    const keyboard = sellerOrderKeyboard('uz', { id: ORDER_ID, status: 'completed', deliveryMethod: 'pickup' }, undefined);
    assert.equal(keyboard, undefined);
  });
});

describe('renderNotification', () => {
  const created = {
    type: 'order_created',
    payload: {
      orderId: ORDER_ID,
      orderNumber: 'SVD-260101-ABC123',
      storeName: 'Gul <script>',
      deliveryMethod: 'seller_delivery',
      items: Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i} <i>`, quantity: 1, lineTotal: 1000 })),
      deliveryFee: 15000,
      total: 27000,
      address: 'Toshkent, Navoiy 7',
      contactName: 'Ali & Vali',
      contactPhone: '+998901234567',
      customerNote: 'tez <olib> keling',
    },
  };

  it('renders a seller new-order message with escaped content and actions', () => {
    const { text, reply_markup } = renderNotification(created, { lang: 'uz', miniAppUrl: APP });
    assert.match(text, /Yangi buyurtma SVD-260101-ABC123/);
    assert.match(text, /Gul &lt;script&gt;/);
    assert.match(text, /Ali &amp; Vali/);
    assert.match(text, /tez &lt;olib&gt; keling/);
    assert.doesNotMatch(text, /<script>|<i>|<olib>/);
    assert.match(text, /yana 2 ta mahsulot/);
    assert.match(text, /Jami: 27 000 so'm/);
    assert.deepEqual(reply_markup.inline_keyboard[0], [{ text: '✅ Tasdiqlash', callback_data: `o:${ORDER_ID}:confirmed` }]);
    assert.equal(reply_markup.inline_keyboard[1][0].web_app.url, `${APP}/#/seller/orders/${ORDER_ID}`);
  });

  it('renders customer status updates in Russian with the reason', () => {
    const { text, reply_markup } = renderNotification(
      { type: 'order_status', payload: { orderId: ORDER_ID, orderNumber: 'SVD-1', storeName: 'S', status: 'cancelled', reason: 'Нет <в> наличии' } },
      { lang: 'ru', miniAppUrl: APP },
    );
    assert.match(text, /Статус: <b>Отменён<\/b>/);
    assert.match(text, /Причина: Нет &lt;в&gt; наличии/);
    assert.equal(reply_markup.inline_keyboard[0][0].web_app.url, `${APP}/#/orders/${ORDER_ID}`);
  });

  it('renders store moderation and omits buttons without MINI_APP_URL', () => {
    const { text, reply_markup } = renderNotification(
      { type: 'store_status', payload: { storeId: ORDER_ID, storeName: 'Gullar', status: 'suspended', reason: 'Qoidabuzarlik' } },
      { lang: 'uz' },
    );
    assert.match(text, /«Gullar» do'koningiz to'xtatildi/);
    assert.match(text, /Sabab: Qoidabuzarlik/);
    assert.equal(reply_markup, undefined);
  });

  it('rejects unknown types', () => {
    assert.throws(() => renderNotification({ type: 'nope', payload: {} }, { lang: 'uz' }), /Unknown notification type/);
  });
});

describe('Telegram error classification', () => {
  const telegramError = (error_code, description, parameters) => ({ response: { error_code, description, parameters } });
  it('treats blocked / chat-not-found as permanent', () => {
    assert.equal(classifyTelegramError(telegramError(403, 'Forbidden: bot was blocked by the user')).permanent, true);
    assert.equal(classifyTelegramError(telegramError(400, 'Bad Request: chat not found')).permanent, true);
  });
  it('honours retry_after on 429', () => {
    const result = classifyTelegramError(telegramError(429, 'Too Many Requests', { retry_after: 7 }));
    assert.equal(result.permanent, false);
    assert.equal(result.retryAfterMs, 7000);
  });
  it('retries server and network errors with capped exponential backoff', () => {
    assert.equal(classifyTelegramError(telegramError(502, 'Bad Gateway')).permanent, false);
    assert.equal(classifyTelegramError(new Error('ECONNRESET')).permanent, false);
    assert.deepEqual([1, 2, 3].map(backoffMs), [5000, 10000, 20000]);
    assert.equal(backoffMs(30), 15 * 60_000);
  });
});

describe('bot configuration', () => {
  const base = { MONGODB_URI: 'mongodb://localhost/x', TELEGRAM_BOT_TOKEN: '123456:abcdefghijklmnopqrstuvwxyz_ABCDEFG' };
  it('defaults to bot off and notifications disabled', () => {
    const env = parseEnv(base);
    assert.equal(env.BOT_MODE, 'off');
    assert.equal(env.NOTIFICATIONS_ENABLED, false);
    assert.equal(env.TELEGRAM_API_ROOT, 'https://api.telegram.org');
  });
  it('requires a strong webhook secret in webhook mode', () => {
    assert.throws(() => parseEnv({ ...base, BOT_MODE: 'webhook' }), /TELEGRAM_WEBHOOK_SECRET is required/);
    assert.throws(() => parseEnv({ ...base, BOT_MODE: 'webhook', TELEGRAM_WEBHOOK_SECRET: 'short' }), /32-256/);
    assert.equal(parseEnv({ ...base, BOT_MODE: 'webhook', TELEGRAM_WEBHOOK_SECRET: 'a'.repeat(40) }).BOT_MODE, 'webhook');
  });
  it('requires an https Mini App URL', () => {
    assert.throws(() => parseEnv({ ...base, MINI_APP_URL: 'http://app.example.com' }), /https/);
    assert.equal(parseEnv({ ...base, MINI_APP_URL: 'https://app.example.com' }).MINI_APP_URL, 'https://app.example.com');
  });
});
