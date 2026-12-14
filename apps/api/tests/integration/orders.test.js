import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { Category } from '../../src/modules/categories/category.model.js';
import { Store } from '../../src/modules/stores/store.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { Cart } from '../../src/modules/cart/cart.model.js';
import { Order } from '../../src/modules/orders/order.model.js';
import { seedCategories } from '../../scripts/seed-categories.js';
import { buildTestConfig } from '../helpers/init-data.js';
import { authHeader, storeInput, telegramUser } from '../helpers/catalog.js';

/**
 * Phase 3 integration tests: cart, checkout, order lifecycle, concurrency.
 * Requires MONGODB_URI_TEST pointing at a REPLICA SET (transactions).
 */
const uri = process.env.MONGODB_URI_TEST;
const skip = uri ? false : 'MONGODB_URI_TEST is not set';

const ADMIN = telegramUser(9001, 'Admin');
const SELLER = telegramUser(2001, 'Dilshod');
const OTHER_SELLER = telegramUser(2002, 'Kamola');
const CUSTOMER = { ...telegramUser(2003, 'Nodira'), last_name: 'Karimova' };
const CUSTOMER_2 = telegramUser(2004, 'Jasur');
const crowd = Array.from({ length: 10 }, (_, i) => telegramUser(3000 + i));

describe('Cart and orders', { skip }, () => {
  let app;
  const ids = {};
  const as = (user) => ({
    get: (url) => request(app).get(`/api/v1${url}`).set('Authorization', authHeader(user)),
    post: (url) => request(app).post(`/api/v1${url}`).set('Authorization', authHeader(user)),
    patch: (url) => request(app).patch(`/api/v1${url}`).set('Authorization', authHeader(user)),
    delete: (url) => request(app).delete(`/api/v1${url}`).set('Authorization', authHeader(user)),
  });
  const checkout = (user, body, key = randomUUID()) => as(user).post('/orders').set('Idempotency-Key', key).send(body);
  const stockOf = async (productId) => (await Product.findById(productId).lean()).stock;
  const ADDRESS = { city: 'Toshkent', street: 'Amir Temur 1', landmark: 'Bank yonida' };

  async function createActiveStore(owner, overrides) {
    const res = await as(owner).post('/seller/stores').send(storeInput([ids.category], overrides)).expect(201);
    await as(ADMIN).patch(`/admin/stores/${res.body.data.store.id}/status`).send({ status: 'active' }).expect(200);
    return res.body.data.store.id;
  }
  async function createProduct(owner, storeId, overrides) {
    const res = await as(owner)
      .post('/seller/products')
      .send({ storeId, categoryId: ids.category, name: 'Mahsulot', price: 100000, stock: 10, status: 'active', ...overrides })
      .expect(201);
    return res.body.data.product.id;
  }

  before(async () => {
    await connectDatabase(uri, { serverSelectionTimeoutMS: 5000 });
    if (!/test/i.test(mongoose.connection.name)) throw new Error('Refusing to use a non-test database');
    await mongoose.connection.dropDatabase();
    await Promise.all([User, Category, Store, Product, Cart, Order].map((m) => m.syncIndexes()));
    await seedCategories();
    app = createApp(buildTestConfig({ ADMIN_TELEGRAM_IDS: [ADMIN.id] }));
    ids.category = (await Category.findOne({ slug: 'ayollar-kiyimi' }).lean())._id.toString();

    // Store A: delivery 15 000 so'm, free from 300 000; pickup enabled.
    ids.storeA = await createActiveStore(SELLER, { name: 'Dilshod Market' });
    ids.dress = await createProduct(SELLER, ids.storeA, { name: "Ko'ylak", price: 250000, stock: 5 });
    ids.scarf = await createProduct(SELLER, ids.storeA, { name: "Ro'mol", price: 20000, stock: 3 });
    ids.draft = await createProduct(SELLER, ids.storeA, { name: 'Qoralama', status: 'draft' });
    // Store B: pickup only.
    ids.storeB = await createActiveStore(OTHER_SELLER, {
      name: 'Kamola Shop',
      delivery: { sellerDelivery: { enabled: false }, pickup: { enabled: true } },
    });
    ids.bag = await createProduct(OTHER_SELLER, ids.storeB, { name: 'Sumka', price: 150000, stock: 2 });
  });

  after(async () => {
    if (mongoose.connection.readyState === 1 && /test/i.test(mongoose.connection.name)) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDatabase();
  });

  // ---------------------------------------------------------------------- cart
  describe('cart', () => {
    it('starts empty and requires authentication', async () => {
      await request(app).get('/api/v1/cart').expect(401);
      const res = await as(CUSTOMER).get('/cart').expect(200);
      assert.deepEqual(res.body.data.cart.items, []);
      assert.equal(res.body.data.cart.subtotal, 0);
    });

    it('adds items, merges quantities and computes a live subtotal', async () => {
      await as(CUSTOMER).post('/cart/items').send({ productId: ids.dress }).expect(200);
      await as(CUSTOMER).post('/cart/items').send({ productId: ids.scarf, quantity: 1 }).expect(200);
      const res = await as(CUSTOMER).post('/cart/items').send({ productId: ids.scarf, quantity: 1 }).expect(200);
      const cart = res.body.data.cart;
      assert.equal(cart.storeId, ids.storeA);
      assert.equal(cart.store.name, 'Dilshod Market');
      assert.equal(cart.items.find((i) => i.productId === ids.scarf).quantity, 2);
      assert.equal(cart.subtotal, 250000 + 2 * 20000);
      assert.equal(cart.itemCount, 3);
      assert.equal(cart.isCheckoutReady, true);
    });

    it('caps quantities at available stock', async () => {
      const res = await as(CUSTOMER).post('/cart/items').send({ productId: ids.scarf, quantity: 2 }).expect(409);
      assert.equal(res.body.error.code, 'INSUFFICIENT_STOCK');
      assert.equal(res.body.error.details.available, 3);
      await as(CUSTOMER).patch(`/cart/items/${ids.scarf}`).send({ quantity: 4 }).expect(409);
      await as(CUSTOMER).patch(`/cart/items/${ids.scarf}`).send({ quantity: 0 }).expect(400);
    });

    it('enforces the single-store rule on the server (409) unless replaceCart is sent', async () => {
      const conflict = await as(CUSTOMER).post('/cart/items').send({ productId: ids.bag }).expect(409);
      assert.equal(conflict.body.error.code, 'CART_STORE_CONFLICT');
      assert.equal(conflict.body.error.details.cartStoreId, ids.storeA);

      const replaced = await as(CUSTOMER_2).post('/cart/items').send({ productId: ids.dress }).expect(200);
      assert.equal(replaced.body.data.cart.storeId, ids.storeA);
      const switched = await as(CUSTOMER_2).post('/cart/items').send({ productId: ids.bag, replaceCart: true }).expect(200);
      assert.equal(switched.body.data.cart.storeId, ids.storeB);
      assert.deepEqual(switched.body.data.cart.items.map((i) => i.productId), [ids.bag]);
    });

    it('rejects unavailable products', async () => {
      const draft = await as(CUSTOMER).post('/cart/items').send({ productId: ids.draft }).expect(404);
      assert.equal(draft.body.error.code, 'PRODUCT_NOT_FOUND');
      await as(CUSTOMER).post('/cart/items').send({ productId: '000000000000000000000000' }).expect(404);
    });

    it('shows live prices and flags items that became unavailable', async () => {
      await as(SELLER).patch(`/seller/products/${ids.scarf}`).send({ price: 25000 }).expect(200);
      let cart = (await as(CUSTOMER).get('/cart').expect(200)).body.data.cart;
      assert.equal(cart.items.find((i) => i.productId === ids.scarf).unitPrice, 25000);

      await as(SELLER).patch(`/seller/products/${ids.scarf}`).send({ status: 'archived' }).expect(200);
      cart = (await as(CUSTOMER).get('/cart').expect(200)).body.data.cart;
      const scarf = cart.items.find((i) => i.productId === ids.scarf);
      assert.equal(scarf.available, false);
      assert.equal(scarf.unavailableReason, 'PRODUCT_UNAVAILABLE');
      assert.equal(cart.isCheckoutReady, false);
      assert.equal(cart.subtotal, 250000);
      await as(SELLER).patch(`/seller/products/${ids.scarf}`).send({ status: 'active', price: 20000 }).expect(200);
    });

    it('removes items and clears the cart', async () => {
      await as(CUSTOMER_2).delete(`/cart/items/${ids.dress}`).expect(404);
      const removed = await as(CUSTOMER_2).delete(`/cart/items/${ids.bag}`).expect(200);
      assert.equal(removed.body.data.cart.items.length, 0);
      assert.equal(removed.body.data.cart.storeId, null);
      await as(CUSTOMER_2).post('/cart/items').send({ productId: ids.bag }).expect(200);
      await as(CUSTOMER_2).delete('/cart').expect(200);
      assert.equal((await as(CUSTOMER_2).get('/cart')).body.data.cart.items.length, 0);
    });

    it('concurrent adds by the same user are not lost', async () => {
      const user = telegramUser(2999);
      await Promise.all(Array.from({ length: 4 }, () => as(user).post('/cart/items').send({ productId: ids.dress })));
      const cart = (await as(user).get('/cart')).body.data.cart;
      assert.equal(cart.items[0].quantity, 4);
      await as(user).delete('/cart').expect(200);
    });
  });

  // ------------------------------------------------------------------ checkout
  describe('checkout', () => {
    it('requires an Idempotency-Key and valid delivery data', async () => {
      const noKey = await as(CUSTOMER).post('/orders').send({ deliveryMethod: 'pickup', contactPhone: '+998901234567' }).expect(400);
      assert.equal(noKey.body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
      await checkout(CUSTOMER, { deliveryMethod: 'seller_delivery', contactPhone: '+998901234567' }).expect(400);
      await checkout(CUSTOMER, { deliveryMethod: 'teleport' }).expect(400);
      const noPhone = await checkout(CUSTOMER, { deliveryMethod: 'pickup' }).expect(400);
      assert.equal(noPhone.body.error.code, 'PHONE_REQUIRED');
    });

    it('rejects an empty cart and an unavailable delivery method', async () => {
      const empty = await checkout(CUSTOMER_2, { deliveryMethod: 'pickup', contactPhone: '+998901234567' }).expect(400);
      assert.equal(empty.body.error.code, 'CART_EMPTY');
      await as(CUSTOMER_2).post('/cart/items').send({ productId: ids.bag }).expect(200);
      const method = await checkout(CUSTOMER_2, { deliveryMethod: 'seller_delivery', deliveryAddress: ADDRESS, contactPhone: '+998901234567' }).expect(400);
      assert.equal(method.body.error.code, 'DELIVERY_METHOD_UNAVAILABLE');
    });

    it('creates the order from server-side data only', async () => {
      // The saved profile phone is used when contactPhone is omitted.
      await as(CUSTOMER).patch('/users/me').send({ phone: '+998935550011' }).expect(200);
      const dressBefore = await stockOf(ids.dress);
      const scarfBefore = await stockOf(ids.scarf);

      const res = await checkout(CUSTOMER, {
        deliveryMethod: 'seller_delivery',
        deliveryAddress: ADDRESS,
        customerNote: 'Kechqurun olib keling',
        // Malicious extras that must be ignored:
        total: 1,
        items: [{ productId: ids.dress, unitPrice: 1, quantity: 1 }],
        storeId: ids.storeB,
        paymentStatus: 'paid',
      }).expect(201);
      const order = res.body.data.order;
      ids.order1 = order.id;

      assert.match(order.orderNumber, /^SVD-\d{6}-[2-9A-HJ-NP-Z]{6}$/);
      assert.equal(order.store.id, ids.storeA);
      assert.equal(order.store.name, 'Dilshod Market');
      assert.deepEqual(
        order.items.map((i) => [i.name, i.unitPrice, i.quantity, i.lineTotal]),
        [["Ko'ylak", 250000, 1, 250000], ["Ro'mol", 20000, 2, 40000]],
      );
      assert.equal(order.subtotal, 290000);
      assert.equal(order.deliveryFee, 15000, 'below the free-delivery threshold');
      assert.equal(order.total, 305000);
      assert.equal(order.paymentMethod, 'cash');
      assert.equal(order.paymentStatus, 'unpaid');
      assert.equal(order.status, 'pending');
      assert.deepEqual(order.contact, { name: 'Nodira Karimova', phone: '+998935550011' });
      assert.equal(order.deliveryAddress.street, 'Amir Temur 1');
      assert.equal(res.headers['idempotent-replayed'], 'false');

      assert.equal(await stockOf(ids.dress), dressBefore - 1);
      assert.equal(await stockOf(ids.scarf), scarfBefore - 2);
      assert.equal((await as(CUSTOMER).get('/cart')).body.data.cart.items.length, 0, 'cart cleared');
    });

    it('keeps product snapshots when products change later', async () => {
      await as(SELLER).patch(`/seller/products/${ids.dress}`).send({ name: "Yangi ko'ylak", price: 999000 }).expect(200);
      const order = (await as(CUSTOMER).get(`/orders/${ids.order1}`).expect(200)).body.data.order;
      assert.equal(order.items[0].name, "Ko'ylak");
      assert.equal(order.items[0].unitPrice, 250000);
      assert.equal(order.total, 305000);
      await as(SELLER).patch(`/seller/products/${ids.dress}`).send({ name: "Ko'ylak", price: 250000 }).expect(200);
    });

    it('applies free delivery above the threshold', async () => {
      await as(CUSTOMER).post('/cart/items').send({ productId: ids.dress, quantity: 2 }).expect(200);
      const res = await checkout(CUSTOMER, { deliveryMethod: 'seller_delivery', deliveryAddress: ADDRESS }).expect(201);
      assert.equal(res.body.data.order.subtotal, 500000);
      assert.equal(res.body.data.order.deliveryFee, 0);
      ids.order2 = res.body.data.order.id;
    });

    it('replays the same Idempotency-Key instead of ordering twice', async () => {
      await as(CUSTOMER_2).delete('/cart').expect(200);
      await as(CUSTOMER_2).post('/cart/items').send({ productId: ids.bag }).expect(200);
      const key = randomUUID();
      const body = { deliveryMethod: 'pickup', contactPhone: '+998901234567' };
      const first = await checkout(CUSTOMER_2, body, key).expect(201);
      const again = await checkout(CUSTOMER_2, body, key).expect(200);
      assert.equal(again.body.data.order.id, first.body.data.order.id);
      assert.equal(again.headers['idempotent-replayed'], 'true');
      assert.equal(await Order.countDocuments({ customerId: (await User.findOne({ telegramId: CUSTOMER_2.id }))._id }), 1);
      assert.equal(await stockOf(ids.bag), 1, 'stock decremented once');
      ids.pickupOrder = first.body.data.order.id;
    });

    it('concurrent requests with the same key create exactly one order', async () => {
      const user = telegramUser(2888);
      await as(user).post('/cart/items').send({ productId: ids.scarf }).expect(200);
      const before = await stockOf(ids.scarf);
      const key = randomUUID();
      const responses = await Promise.all(
        Array.from({ length: 5 }, () => checkout(user, { deliveryMethod: 'pickup', contactPhone: '+998901234567' }, key)),
      );
      const statuses = responses.map((r) => r.status).sort();
      assert.ok(statuses.every((s) => s === 200 || s === 201), `statuses: ${statuses}`);
      assert.equal(statuses.filter((s) => s === 201).length, 1);
      assert.equal(new Set(responses.map((r) => r.body.data.order.id)).size, 1);
      assert.equal(await stockOf(ids.scarf), before - 1);
    });

    it('rolls everything back when any item lacks stock', async () => {
      const user = telegramUser(2777);
      await Product.updateOne({ _id: ids.scarf }, { stock: 3 });
      await as(user).post('/cart/items').send({ productId: ids.dress, quantity: 1 }).expect(200);
      await as(user).post('/cart/items').send({ productId: ids.scarf, quantity: 1 }).expect(200);
      // Another sale empties the scarf stock after it was added to the cart.
      await Product.updateOne({ _id: ids.scarf }, { stock: 0 });
      const dressBefore = await stockOf(ids.dress);

      const res = await checkout(user, { deliveryMethod: 'pickup', contactPhone: '+998901234567' }).expect(409);
      assert.equal(res.body.error.code, 'INSUFFICIENT_STOCK');
      assert.equal(res.body.error.details.productId, ids.scarf);
      assert.equal(await stockOf(ids.dress), dressBefore, 'first item reservation rolled back');
      assert.equal((await as(user).get('/cart')).body.data.cart.items.length, 2, 'cart kept');
      await Product.updateOne({ _id: ids.scarf }, { stock: 3 });
      await as(user).delete('/cart').expect(200);
    });

    it('never oversells under concurrent orders', async () => {
      const limited = await createProduct(SELLER, ids.storeA, { name: 'Cheklangan', price: 50000, stock: 5 });
      for (const user of crowd) await as(user).post('/cart/items').send({ productId: limited }).expect(200);

      const responses = await Promise.all(
        crowd.map((user) => checkout(user, { deliveryMethod: 'pickup', contactPhone: '+998901234567' })),
      );
      const created = responses.filter((r) => r.status === 201);
      const rejected = responses.filter((r) => r.status === 409);
      assert.equal(created.length, 5, `statuses: ${responses.map((r) => r.status)}`);
      assert.equal(rejected.length, 5);
      assert.ok(rejected.every((r) => r.body.error.code === 'INSUFFICIENT_STOCK'));
      assert.equal(await stockOf(limited), 0);
      assert.equal(await Order.countDocuments({ 'items.productId': limited }), 5);
    });

    it('refuses checkout when the store is no longer active', async () => {
      const user = telegramUser(2666);
      await as(user).post('/cart/items').send({ productId: ids.dress }).expect(200);
      await as(ADMIN).patch(`/admin/stores/${ids.storeA}/status`).send({ status: 'suspended', reason: 'Tekshiruv' }).expect(200);
      const res = await checkout(user, { deliveryMethod: 'pickup', contactPhone: '+998901234567' }).expect(409);
      assert.equal(res.body.error.code, 'STORE_UNAVAILABLE');
      await as(ADMIN).patch(`/admin/stores/${ids.storeA}/status`).send({ status: 'active' }).expect(200);
      await as(user).delete('/cart').expect(200);
    });
  });

  // ------------------------------------------------------------ order access
  describe('order access and lifecycle', () => {
    it('customers see only their own orders', async () => {
      const list = await as(CUSTOMER).get('/orders').expect(200);
      assert.equal(list.body.meta.total, 2);
      const forbidden = await as(CUSTOMER_2).get(`/orders/${ids.order1}`).expect(403);
      assert.equal(forbidden.body.error.code, 'ORDER_FORBIDDEN');
      await as(CUSTOMER).get('/orders/000000000000000000000000').expect(404);
      const filtered = await as(CUSTOMER).get('/orders?status=completed').expect(200);
      assert.equal(filtered.body.meta.total, 0);
    });

    it('sellers see only their own store orders', async () => {
      const list = await as(SELLER).get(`/seller/orders?storeId=${ids.storeA}&status=pending`).expect(200);
      assert.ok(list.body.meta.total >= 2);
      await as(OTHER_SELLER).get(`/seller/orders?storeId=${ids.storeA}`).expect(403);
      await as(OTHER_SELLER).get(`/seller/orders/${ids.order1}`).expect(403);
      await as(OTHER_SELLER).patch(`/seller/orders/${ids.order1}/status`).send({ status: 'confirmed' }).expect(403);
      await as(CUSTOMER).patch(`/seller/orders/${ids.order1}/status`).send({ status: 'confirmed' }).expect(403);
      const one = await as(SELLER).get(`/seller/orders/${ids.order1}`).expect(200);
      assert.equal(one.body.data.order.contact.phone, '+998935550011');
    });

    it('walks a seller-delivery order through to completion (cash paid)', async () => {
      const step = (status, expected = 200) =>
        as(SELLER).patch(`/seller/orders/${ids.order1}/status`).send({ status }).expect(expected);
      const invalid = await step('completed', 409);
      assert.equal(invalid.body.error.code, 'INVALID_STATUS_TRANSITION');
      await step('confirmed');
      const notCancellable = await as(CUSTOMER).post(`/orders/${ids.order1}/cancel`).send({}).expect(409);
      assert.equal(notCancellable.body.error.code, 'ORDER_NOT_CANCELLABLE');
      await step('preparing');
      await step('ready_for_pickup', 409); // wrong hand-over for seller delivery
      await step('delivering');
      await step('cancelled', 400); // missing reason → validation
      const done = (await step('completed')).body.data.order;
      assert.equal(done.status, 'completed');
      assert.equal(done.paymentStatus, 'paid');
      assert.deepEqual(done.statusHistory.map((e) => e.status), ['pending', 'confirmed', 'preparing', 'delivering', 'completed']);
      await step('pending', 400);
    });

    it('customer cancellation restores stock exactly once, even when repeated concurrently', async () => {
      const before = await stockOf(ids.dress);
      const responses = await Promise.all(
        Array.from({ length: 4 }, () => as(CUSTOMER).post(`/orders/${ids.order2}/cancel`).send({ reason: "Fikrim o'zgardi" })),
      );
      const statuses = responses.map((r) => r.status).sort();
      assert.equal(statuses.filter((s) => s === 200).length, 1, `statuses: ${statuses}`);
      assert.ok(statuses.every((s) => s === 200 || s === 409));
      assert.equal(await stockOf(ids.dress), before + 2);

      const order = (await as(CUSTOMER).get(`/orders/${ids.order2}`)).body.data.order;
      assert.equal(order.status, 'cancelled');
      assert.equal(order.cancelReason, "Fikrim o'zgardi");
      assert.equal(order.statusHistory.at(-1).by, 'customer');
    });

    it('seller cancellation requires a reason and restores stock', async () => {
      const before = await stockOf(ids.bag);
      await as(OTHER_SELLER).patch(`/seller/orders/${ids.pickupOrder}/status`).send({ status: 'confirmed' }).expect(200);
      const res = await as(OTHER_SELLER)
        .patch(`/seller/orders/${ids.pickupOrder}/status`)
        .send({ status: 'cancelled', reason: 'Mahsulot tugadi' })
        .expect(200);
      assert.equal(res.body.data.order.cancelReason, 'Mahsulot tugadi');
      assert.equal(await stockOf(ids.bag), before + 1);
      await as(OTHER_SELLER).patch(`/seller/orders/${ids.pickupOrder}/status`).send({ status: 'confirmed' }).expect(409);
    });
  });

  describe('profile phone', () => {
    it('validates and clears the phone', async () => {
      await as(CUSTOMER).patch('/users/me').send({ phone: '123' }).expect(400);
      await as(CUSTOMER).patch('/users/me').send({}).expect(400);
      const cleared = await as(CUSTOMER).patch('/users/me').send({ phone: null }).expect(200);
      assert.equal(cleared.body.data.user.phone, null);
    });
  });
});
