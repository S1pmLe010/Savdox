import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { Telegram } from 'telegraf';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { Category } from '../../src/modules/categories/category.model.js';
import { Store } from '../../src/modules/stores/store.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { Cart } from '../../src/modules/cart/cart.model.js';
import { Order } from '../../src/modules/orders/order.model.js';
import { Notification } from '../../src/modules/notifications/notification.model.js';
import { createNotificationWorker } from '../../src/modules/notifications/notification.worker.js';
import { createBot, createTelegramOptions } from '../../src/modules/telegram/bot.js';
import { seedCategories } from '../../scripts/seed-categories.js';
import { TEST_BOT_TOKEN, buildTestConfig } from '../helpers/init-data.js';
import { authHeader, storeInput, telegramUser } from '../helpers/catalog.js';
import { callbackUpdate, messageUpdate, startFakeTelegram } from '../helpers/fake-telegram.js';

/**
 * Phase 5: transactional notification outbox, delivery worker and bot,
 * against a real MongoDB replica set and a fake Telegram Bot API server.
 */
const uri = process.env.MONGODB_URI_TEST;
const skip = uri ? false : 'MONGODB_URI_TEST is not set';

const ADMIN = telegramUser(9101, 'Admin');
const SELLER = { ...telegramUser(5101, 'Dilshod'), language_code: 'uz' };
const OTHER = telegramUser(5102, 'Begona');
const CUSTOMER = { ...telegramUser(5103, 'Olga'), language_code: 'ru' };
const BLOCKED = telegramUser(5104, 'Blocked');
const WEBHOOK_SECRET = 'test_webhook_secret_0123456789_abcdef';
const silent = { info() {}, warn() {}, error() {} };

describe('Notifications and bot', { skip }, () => {
  let app;
  let fake;
  let config;
  let bot;
  const ids = {};
  const as = (user) => ({
    get: (url) => request(app).get(`/api/v1${url}`).set('Authorization', authHeader(user)),
    post: (url) => request(app).post(`/api/v1${url}`).set('Authorization', authHeader(user)),
    patch: (url) => request(app).patch(`/api/v1${url}`).set('Authorization', authHeader(user)),
  });
  const worker = (overrides = {}) =>
    createNotificationWorker({
      telegram: new Telegram(TEST_BOT_TOKEN, createTelegramOptions(config)),
      miniAppUrl: config.MINI_APP_URL,
      maxAgeSeconds: 3600,
      pollIntervalMs: 1000,
      logger: silent,
      minIntervalMs: 0,
      ...overrides,
    });
  async function placeOrder(user = CUSTOMER, quantity = 1, deliveryMethod = 'pickup') {
    await as(user).post('/cart/items').send({ productId: ids.product, quantity, replaceCart: true }).expect(200);
    const res = await as(user)
      .post('/orders')
      .set('Idempotency-Key', randomUUID())
      .send({ deliveryMethod, contactPhone: '+998935554433', customerNote: 'Kechqurun <tez>' })
      .expect(201);
    return res.body.data.order;
  }
  const sentTo = (chatId) => fake.callsOf('sendMessage').filter((c) => c.body.chat_id === chatId);

  before(async () => {
    fake = await startFakeTelegram();
    await connectDatabase(uri, { serverSelectionTimeoutMS: 5000 });
    if (!/test/i.test(mongoose.connection.name)) throw new Error('Refusing to use a non-test database');
    await mongoose.connection.dropDatabase();
    await Promise.all([User, Category, Store, Product, Cart, Order, Notification].map((m) => m.syncIndexes()));
    await seedCategories();
    config = buildTestConfig({
      ADMIN_TELEGRAM_IDS: [ADMIN.id],
      TELEGRAM_API_ROOT: fake.apiRoot,
      BOT_MODE: 'webhook',
      TELEGRAM_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    bot = createBot({ config, logger: silent });
    app = createApp(config, { bot });
    ids.category = (await Category.findOne({ slug: 'ayollar-kiyimi' }).lean())._id.toString();

    // Users exist once they have called the API.
    for (const user of [SELLER, OTHER, CUSTOMER, BLOCKED]) await as(user).get('/users/me').expect(200);
    await User.updateOne({ telegramId: BLOCKED.id }, { isBlocked: true });

    const store = await as(SELLER).post('/seller/stores').send(storeInput([ids.category], { name: 'Gullar <olami>' })).expect(201);
    ids.store = store.body.data.store.id;
    await as(ADMIN).patch(`/admin/stores/${ids.store}/status`).send({ status: 'active' }).expect(200);
    const product = await as(SELLER)
      .post('/seller/products')
      .send({ storeId: ids.store, categoryId: ids.category, name: 'Atirgul', price: 50000, stock: 100, status: 'active' })
      .expect(201);
    ids.product = product.body.data.product.id;
  });

  beforeEach(() => fake.reset());

  after(async () => {
    await disconnectDatabase();
    await fake.close();
  });

  it('queues a store-approval notification for the owner and delivers it', async () => {
    const queued = await Notification.findOne({ type: 'store_status' }).lean();
    assert.equal(queued.chatId, SELLER.id);
    assert.equal(queued.status, 'pending');
    assert.equal(queued.payload.status, 'active');

    const counts = await worker().processBatch();
    assert.equal(counts.sent, 1);
    const [call] = sentTo(SELLER.id);
    assert.match(call.body.text, /«Gullar &lt;olami&gt;» do'koningiz tasdiqlandi/);
    assert.equal(call.body.parse_mode, 'HTML');
    assert.equal((await Notification.findById(queued._id).lean()).status, 'sent');
  });

  it('queues the new-order notification in the checkout transaction (once, even on replay)', async () => {
    await as(CUSTOMER).post('/cart/items').send({ productId: ids.product, quantity: 2, replaceCart: true }).expect(200);
    const key = randomUUID();
    const body = { deliveryMethod: 'pickup', contactPhone: '+998935554433' };
    const first = await as(CUSTOMER).post('/orders').set('Idempotency-Key', key).send(body).expect(201);
    await as(CUSTOMER).post('/orders').set('Idempotency-Key', key).send(body).expect(200);
    const orderId = first.body.data.order.id;

    const rows = await Notification.find({ 'payload.orderId': orderId }).lean();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, 'order_created');
    assert.equal(rows[0].chatId, SELLER.id);

    await worker().processBatch();
    const [call] = sentTo(SELLER.id);
    assert.match(call.body.text, /Yangi buyurtma SVD-/);
    assert.match(call.body.text, /Atirgul × 2 — 100 000 so'm/);
    assert.deepEqual(call.body.reply_markup.inline_keyboard[0][0], { text: '✅ Tasdiqlash', callback_data: `o:${orderId}:confirmed` });
    assert.equal(call.body.reply_markup.inline_keyboard[1][0].web_app.url, `https://app.savdox.test/#/seller/orders/${orderId}`);
  });

  it('does not queue anything when checkout fails', async () => {
    const before = await Notification.countDocuments();
    await as(CUSTOMER).post('/cart/items').send({ productId: ids.product, quantity: 1, replaceCart: true }).expect(200);
    await Product.updateOne({ _id: ids.product }, { stock: 0 });
    await as(CUSTOMER).post('/orders').set('Idempotency-Key', randomUUID()).send({ deliveryMethod: 'pickup', contactPhone: '+998935554433' }).expect(409);
    await Product.updateOne({ _id: ids.product }, { stock: 100 });
    assert.equal(await Notification.countDocuments(), before);
  });

  it('lets the owner advance an order from the bot; the customer is notified in Russian', async () => {
    const order = await placeOrder();
    await worker().processBatch();
    fake.reset();

    await bot.handleUpdate(callbackUpdate(SELLER, `o:${order.id}:confirmed`));
    assert.equal((await Order.findById(order.id).lean()).status, 'confirmed');
    const [answer] = fake.callsOf('answerCallbackQuery');
    assert.equal(answer.body.text, 'Holat yangilandi: Tasdiqlandi');
    const [edit] = fake.callsOf('editMessageReplyMarkup');
    assert.equal(edit.body.reply_markup.inline_keyboard[0][0].callback_data, `o:${order.id}:preparing`);

    const counts = await worker().processBatch();
    assert.equal(counts.sent, 1);
    const [message] = sentTo(CUSTOMER.id);
    assert.match(message.body.text, /Заказ <b>SVD-.*Статус: <b>Подтверждён<\/b>/s);
    assert.equal(message.body.reply_markup.inline_keyboard[0][0].web_app.url, `https://app.savdox.test/#/orders/${order.id}`);
  });

  it('refuses bot actions from non-owners, stale buttons and cancellations', async () => {
    const order = await placeOrder();
    fake.reset();

    await bot.handleUpdate(callbackUpdate(OTHER, `o:${order.id}:confirmed`));
    assert.equal((await Order.findById(order.id).lean()).status, 'pending');
    assert.equal(fake.callsOf('answerCallbackQuery')[0].body.show_alert, true);

    await bot.handleUpdate(callbackUpdate(SELLER, `o:${order.id}:preparing`)); // not a valid transition from pending
    await bot.handleUpdate(callbackUpdate(SELLER, `o:${order.id}:cancelled`)); // needs a reason: Mini App only
    await bot.handleUpdate(callbackUpdate(SELLER, 'garbage'));
    assert.equal((await Order.findById(order.id).lean()).status, 'pending');
    const answers = fake.callsOf('answerCallbackQuery').slice(1);
    assert.equal(answers.length, 3);
    for (const a of answers) assert.equal(a.body.text, "Bu tugma endi amal qilmaydi.");

    await bot.handleUpdate(callbackUpdate(BLOCKED, `o:${order.id}:confirmed`));
    assert.equal(fake.callsOf('answerCallbackQuery').at(-1).body.text, 'Hisobingiz bloklangan.');
  });

  it('notifies the seller when the customer cancels, and the customer when the seller cancels', async () => {
    const first = await placeOrder();
    await as(CUSTOMER).post(`/orders/${first.id}/cancel`).send({ reason: 'Fikrim <o\'zgardi>' }).expect(200);
    const sellerNote = await Notification.findOne({ type: 'order_cancelled_by_customer', 'payload.orderId': first.id }).lean();
    assert.equal(sellerNote.chatId, SELLER.id);

    const second = await placeOrder();
    await as(SELLER).patch(`/seller/orders/${second.id}/status`).send({ status: 'cancelled', reason: 'Tugadi' }).expect(200);
    const customerNote = await Notification.findOne({ type: 'order_status', 'payload.orderId': second.id }).lean();
    assert.equal(customerNote.chatId, CUSTOMER.id);
    assert.equal(customerNote.payload.reason, 'Tugadi');

    await worker().processBatch();
    assert.match(sentTo(SELLER.id).find((c) => /Mijoz buyurtmani bekor qildi/.test(c.body.text)).body.text, /Sabab: Fikrim &lt;o'zgardi&gt;/);
    assert.match(sentTo(CUSTOMER.id).at(-1).body.text, /Причина: Tugadi/);
  });

  it('marks blocked/unreachable chats failed without retrying', async () => {
    await placeOrder();
    fake.failFor(SELLER.id, { error_code: 403, description: 'Forbidden: bot was blocked by the user' });
    const counts = await worker().processBatch();
    assert.equal(counts.failed, 1);
    const failed = await Notification.findOne({ status: 'failed' }).sort({ _id: -1 }).lean();
    assert.match(failed.lastError, /^403 Forbidden/);
    assert.equal(failed.attempts, 1);
  });

  it('retries after 429 (retry_after) and transient errors, then delivers', async () => {
    await placeOrder();
    let clock = new Date();
    const w = worker({ now: () => clock });

    fake.failFor(SELLER.id, { error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 30 }, times: 1 });
    assert.equal((await w.processBatch()).retry, 1);
    const pending = await Notification.findOne({ status: 'pending' }).lean();
    assert.equal(pending.nextAttemptAt.getTime() - clock.getTime(), 30_000);
    assert.equal((await w.processBatch()).retry, 0, 'not due yet');

    clock = new Date(clock.getTime() + 31_000);
    fake.failFor(SELLER.id, { error_code: 502, description: 'Bad Gateway', times: 1 });
    assert.equal((await w.processBatch()).retry, 1);
    const again = await Notification.findById(pending._id).lean();
    assert.equal(again.nextAttemptAt.getTime() - clock.getTime(), 10_000, 'second attempt backs off 10 s');

    clock = new Date(clock.getTime() + 11_000);
    assert.equal((await w.processBatch()).sent, 1);
    assert.equal((await Notification.findById(pending._id).lean()).attempts, 3);
  });

  it('expires notifications that are too old instead of sending them', async () => {
    await placeOrder();
    const w = worker({ now: () => new Date(Date.now() + 2 * 3600_000) });
    const counts = await w.processBatch();
    assert.equal(counts.expired, 1);
    assert.equal(fake.callsOf('sendMessage').length, 0);
  });

  it('delivers each notification exactly once with concurrent workers and reclaims stale leases', async () => {
    for (let i = 0; i < 6; i += 1) await placeOrder();
    // Simulate a worker that crashed mid-send an hour ago.
    const crashed = await Notification.findOneAndUpdate(
      { status: 'pending' },
      { status: 'sending', lockedUntil: new Date(Date.now() - 3600_000), attempts: 1 },
      { returnDocument: 'after' },
    );
    const results = await Promise.all([worker().processBatch(), worker().processBatch(), worker().processBatch()]);
    const sent = results.reduce((sum, r) => sum + r.sent, 0);
    assert.equal(sent, 6);
    assert.equal(fake.callsOf('sendMessage').length, 6);
    assert.equal(await Notification.countDocuments({ status: { $in: ['pending', 'sending'] } }), 0);
    assert.equal((await Notification.findById(crashed._id).lean()).status, 'sent');
  });

  it('answers /start with a Mini App button and ignores group chats', async () => {
    await bot.handleUpdate(messageUpdate(CUSTOMER, '/start'));
    const [reply] = fake.callsOf('sendMessage');
    assert.equal(reply.body.chat_id, CUSTOMER.id);
    assert.match(reply.body.text, /Здравствуйте, Olga!/);
    assert.deepEqual(reply.body.reply_markup.inline_keyboard[0][0], { text: '🛍 Открыть магазин', web_app: { url: 'https://app.savdox.test/#/' } });

    await bot.handleUpdate(messageUpdate(SELLER, '/start', { chatType: 'group' }));
    assert.equal(fake.callsOf('sendMessage').length, 1);

    await bot.handleUpdate(messageUpdate(BLOCKED, '/start'));
    assert.equal(fake.callsOf('sendMessage').at(-1).body.text, 'Hisobingiz bloklangan.');
  });

  it('creates a user on first /start from Telegram', async () => {
    const NEWBIE = { ...telegramUser(5199, 'Yangi'), language_code: 'uz' };
    await bot.handleUpdate(messageUpdate(NEWBIE, '/start'));
    assert.ok(await User.exists({ telegramId: NEWBIE.id }));
  });

  it('lists recent orders and seller stores with pending counts', async () => {
    await bot.handleUpdate(messageUpdate(CUSTOMER, '/orders'));
    assert.match(fake.callsOf('sendMessage')[0].body.text, /Ваши последние заказы:[\s\S]*SVD-/);

    const pending = await Order.countDocuments({ storeId: ids.store, status: 'pending' });
    await bot.handleUpdate(messageUpdate(SELLER, '/seller'));
    assert.match(fake.callsOf('sendMessage')[1].body.text, new RegExp(`Gullar &lt;olami&gt;</b> — Faol, yangi buyurtmalar: ${pending}`));

    await bot.handleUpdate(messageUpdate(OTHER, '/seller'));
    assert.match(fake.callsOf('sendMessage')[2].body.text, /Sizda hali do'kon yo'q/);
  });

  it('accepts webhook updates only with the secret header', async () => {
    const update = messageUpdate(SELLER, '/help');
    await request(app).post('/api/v1/telegram/webhook').send(update).expect(401);
    await request(app).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'wrong').send(update).expect(401);
    assert.equal(fake.callsOf('sendMessage').length, 0);

    await request(app)
      .post('/api/v1/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', WEBHOOK_SECRET)
      .send({ hello: 'x' })
      .expect(400);
    await request(app).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', WEBHOOK_SECRET).send(update).expect(200);
    assert.match(fake.callsOf('sendMessage')[0].body.text, /\/orders — oxirgi buyurtmalarim/);
  });

  it('does not expose the webhook when the bot is not in webhook mode', async () => {
    const plain = createApp(buildTestConfig({ TELEGRAM_API_ROOT: fake.apiRoot }), { bot });
    await request(plain).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', WEBHOOK_SECRET).send({ update_id: 1 }).expect(404);
  });
});
