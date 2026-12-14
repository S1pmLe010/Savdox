import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { User } from '../../src/modules/users/user.model.js';
import { Category } from '../../src/modules/categories/category.model.js';
import { Store } from '../../src/modules/stores/store.model.js';
import { Product } from '../../src/modules/products/product.model.js';
import { seedCategories } from '../../scripts/seed-categories.js';
import { buildTestConfig } from '../helpers/init-data.js';
import { PNG_1X1, authHeader, storeInput, telegramUser } from '../helpers/catalog.js';

/**
 * Phase 2 integration tests: categories, stores, products, admin.
 * Runs only when MONGODB_URI_TEST is set. Tests in this file build on each
 * other's state (sequential, one database).
 */
const uri = process.env.MONGODB_URI_TEST;
const skip = uri ? false : 'MONGODB_URI_TEST is not set';

const ADMIN = telegramUser(9001, 'Admin');
const SELLER_A = telegramUser(1001, 'Aziza');
const SELLER_B = telegramUser(1002, 'Bobur');
const CUSTOMER = telegramUser(1003, 'Sardor');

describe('Catalog (categories, stores, products, admin)', { skip }, () => {
  let app;
  let uploadDir;
  let api;
  const ids = {};

  const as = (user) => ({
    get: (url) => request(app).get(url).set('Authorization', authHeader(user)),
    post: (url) => request(app).post(url).set('Authorization', authHeader(user)),
    patch: (url) => request(app).patch(url).set('Authorization', authHeader(user)),
    put: (url) => request(app).put(url).set('Authorization', authHeader(user)),
    delete: (url) => request(app).delete(url).set('Authorization', authHeader(user)),
  });

  before(async () => {
    await connectDatabase(uri, { serverSelectionTimeoutMS: 5000 });
    if (!/test/i.test(mongoose.connection.name)) throw new Error('Refusing to use a non-test database');
    await mongoose.connection.dropDatabase();
    await Promise.all([User, Category, Store, Product].map((model) => model.syncIndexes()));
    await seedCategories();

    uploadDir = await mkdtemp(path.join(os.tmpdir(), 'savdox-uploads-'));
    app = createApp(
      buildTestConfig({ ADMIN_TELEGRAM_IDS: [ADMIN.id], MAX_STORES_PER_OWNER: 2, LOCAL_UPLOAD_DIR: uploadDir }),
    );
    api = (url) => `/api/v1${url}`;

    const cats = await Category.find().lean();
    const bySlug = Object.fromEntries(cats.map((c) => [c.slug, c._id.toString()]));
    Object.assign(ids, {
      clothing: bySlug['kiyim-kechak'],
      women: bySlug['ayollar-kiyimi'],
      electronics: bySlug.elektronika,
      phones: bySlug.telefonlar,
    });
  });

  after(async () => {
    if (mongoose.connection.readyState === 1 && /test/i.test(mongoose.connection.name)) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDatabase();
    if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
  });

  // ---------------------------------------------------------------- categories
  describe('categories', () => {
    it('lists seeded active categories, flat and as a tree', async () => {
      const flat = await request(app).get(api('/categories')).expect(200);
      assert.ok(flat.body.data.categories.length >= 20);
      const tree = await request(app).get(api('/categories?tree=true')).expect(200);
      const clothing = tree.body.data.categories.find((c) => c.slug === 'kiyim-kechak');
      assert.ok(clothing.children.some((c) => c.slug === 'ayollar-kiyimi'));
      assert.ok(tree.body.data.categories.every((c) => c.parentId === null));
    });

    it('gets a category by slug, 404 for unknown', async () => {
      const res = await request(app).get(api('/categories/telefonlar')).expect(200);
      assert.equal(res.body.data.category.parentId, ids.electronics);
      await request(app).get(api('/categories/yoq')).expect(404);
    });

    it('admin endpoints require authentication and admin rights', async () => {
      await request(app).post(api('/admin/categories')).send({ name: 'Sport' }).expect(401);
      const res = await as(SELLER_A).post(api('/admin/categories')).send({ name: 'Sport' }).expect(403);
      assert.equal(res.body.error.code, 'ADMIN_REQUIRED');
    });

    it('admin creates, validates and deactivates categories', async () => {
      const created = await as(ADMIN).post(api('/admin/categories')).send({ name: 'Sport tovarlari', icon: '⚽' }).expect(201);
      assert.equal(created.body.data.category.slug, 'sport-tovarlari');
      ids.sport = created.body.data.category.id;

      const dup = await as(ADMIN).post(api('/admin/categories')).send({ name: 'Sport tovarlari' }).expect(409);
      assert.equal(dup.body.error.code, 'CATEGORY_SLUG_TAKEN');

      const tooDeep = await as(ADMIN).post(api('/admin/categories')).send({ name: 'Smartfonlar', parentId: ids.phones }).expect(400);
      assert.equal(tooDeep.body.error.code, 'INVALID_PARENT');

      await as(ADMIN).patch(api(`/admin/categories/${ids.sport}`)).send({ isActive: false }).expect(200);
      const list = await request(app).get(api('/categories')).expect(200);
      assert.ok(!list.body.data.categories.some((c) => c.id === ids.sport));
      const all = await as(ADMIN).get(api('/admin/categories')).expect(200);
      assert.equal(all.body.data.categories.find((c) => c.id === ids.sport).isActive, false);
    });
  });

  // -------------------------------------------------------------------- stores
  describe('stores', () => {
    it('creates a pending store owned by the caller, ignoring client-sent owner/status/slug', async () => {
      const owner = await as(SELLER_B).get(api('/users/me')).expect(200);
      const res = await as(SELLER_A)
        .post(api('/seller/stores'))
        .send({ ...storeInput([ids.clothing]), status: 'active', ownerId: owner.body.data.user.id, slug: 'hack' })
        .expect(201);
      const store = res.body.data.store;
      assert.equal(store.status, 'pending');
      assert.equal(store.slug, 'malika-moda');
      assert.notEqual(store.ownerId, owner.body.data.user.id);
      ids.storeA = store.id;
    });

    it('validates input', async () => {
      const noDelivery = storeInput([ids.clothing], {
        delivery: { sellerDelivery: { enabled: false }, pickup: { enabled: false } },
      });
      await as(SELLER_A).post(api('/seller/stores')).send(noDelivery).expect(400);
      const badCategory = await as(SELLER_A).post(api('/seller/stores')).send(storeInput([ids.sport])).expect(400);
      assert.equal(badCategory.body.error.code, 'INVALID_CATEGORY');
      await as(SELLER_A).post(api('/seller/stores')).send(storeInput([ids.clothing], { phone: 'abc' })).expect(400);
      await request(app).post(api('/seller/stores')).send(storeInput([ids.clothing])).expect(401);
    });

    it('generates unique slugs and enforces the per-owner store limit', async () => {
      const second = await as(SELLER_B).post(api('/seller/stores')).send(storeInput([ids.electronics])).expect(201);
      assert.match(second.body.data.store.slug, /^malika-moda-[0-9a-f]{6}$/);
      ids.storeB = second.body.data.store.id;

      await as(SELLER_A).post(api('/seller/stores')).send(storeInput([ids.electronics], { name: 'Aziza Tech' })).expect(201);
      const third = await as(SELLER_A).post(api('/seller/stores')).send(storeInput([ids.clothing], { name: 'Uchinchi' })).expect(409);
      assert.equal(third.body.error.code, 'STORE_LIMIT_REACHED');

      const own = await as(SELLER_A).get(api('/seller/stores')).expect(200);
      assert.equal(own.body.data.stores.length, 2);
    });

    it('owners only: other users get 403, missing stores 404', async () => {
      const read = await as(SELLER_B).get(api(`/seller/stores/${ids.storeA}`)).expect(403);
      assert.equal(read.body.error.code, 'STORE_FORBIDDEN');
      await as(SELLER_B).patch(api(`/seller/stores/${ids.storeA}`)).send({ name: 'Hacked' }).expect(403);
      await as(SELLER_A).get(api('/seller/stores/000000000000000000000000')).expect(404);
      await as(SELLER_A).get(api('/seller/stores/not-an-id')).expect(400);

      const ok = await as(SELLER_A).patch(api(`/seller/stores/${ids.storeA}`)).send({ description: 'Yangi tavsif' }).expect(200);
      assert.equal(ok.body.data.store.description, 'Yangi tavsif');
      assert.equal(ok.body.data.store.slug, 'malika-moda');
    });

    it('pending stores are hidden from the public catalog', async () => {
      const list = await request(app).get(api('/stores')).expect(200);
      assert.equal(list.body.data.stores.length, 0);
      await request(app).get(api('/stores/malika-moda')).expect(404);
    });

    it('admin approves stores; public list, search and category filter work', async () => {
      const pending = await as(ADMIN).get(api('/admin/stores?status=pending')).expect(200);
      assert.equal(pending.body.meta.total, 3);

      await as(ADMIN).patch(api(`/admin/stores/${ids.storeA}/status`)).send({ status: 'active' }).expect(200);
      await as(ADMIN).patch(api(`/admin/stores/${ids.storeB}/status`)).send({ status: 'active' }).expect(200);
      await as(SELLER_A).patch(api(`/admin/stores/${ids.storeA}/status`)).send({ status: 'active' }).expect(403);

      const list = await request(app).get(api('/stores')).expect(200);
      assert.equal(list.body.meta.total, 2);
      assert.equal(list.body.data.stores[0].ownerId, undefined, 'public view hides owner');
      assert.equal(list.body.data.stores[0].status, undefined);

      const byCategory = await request(app).get(api(`/stores?categoryId=${ids.electronics}`)).expect(200);
      assert.deepEqual(byCategory.body.data.stores.map((s) => s.id), [ids.storeB]);

      const search = await request(app).get(api('/stores?q=malika')).expect(200);
      assert.equal(search.body.meta.total, 2);

      const one = await request(app).get(api('/stores/malika-moda')).expect(200);
      assert.equal(one.body.data.store.id, ids.storeA);
    });

    it('suspension requires a reason, blocks owner edits and hides the store', async () => {
      await as(ADMIN).patch(api(`/admin/stores/${ids.storeB}/status`)).send({ status: 'suspended' }).expect(400);
      const res = await as(ADMIN)
        .patch(api(`/admin/stores/${ids.storeB}/status`))
        .send({ status: 'suspended', reason: 'Shikoyatlar' })
        .expect(200);
      assert.equal(res.body.data.store.statusReason, 'Shikoyatlar');

      const edit = await as(SELLER_B).patch(api(`/seller/stores/${ids.storeB}`)).send({ name: 'Yangi' }).expect(403);
      assert.equal(edit.body.error.code, 'STORE_SUSPENDED');
      const own = await as(SELLER_B).get(api(`/seller/stores/${ids.storeB}`)).expect(200);
      assert.equal(own.body.data.store.status, 'suspended');
      const list = await request(app).get(api('/stores')).expect(200);
      assert.equal(list.body.meta.total, 1);
    });

    it('uploads a store logo with real image validation', async () => {
      const res = await as(SELLER_A)
        .put(api(`/seller/stores/${ids.storeA}/logo`))
        .set('Content-Type', 'image/png')
        .send(PNG_1X1)
        .expect(200);
      const logoUrl = res.body.data.store.logoUrl;
      assert.match(logoUrl, /\/uploads\/stores\/[0-9a-f]{24}\/[0-9a-f-]+\.png$/);

      const served = await request(app).get(new URL(logoUrl).pathname).expect(200);
      assert.equal(served.headers['content-type'], 'image/png');

      const fake = await as(SELLER_A)
        .put(api(`/seller/stores/${ids.storeA}/logo`))
        .set('Content-Type', 'image/png')
        .send(Buffer.from('<script>alert(1)</script> padding'))
        .expect(400);
      assert.equal(fake.body.error.code, 'INVALID_IMAGE');

      await as(SELLER_A)
        .put(api(`/seller/stores/${ids.storeA}/logo`))
        .set('Content-Type', 'image/svg+xml')
        .send('<svg/>')
        .expect(415);
      await as(SELLER_B)
        .put(api(`/seller/stores/${ids.storeA}/logo`))
        .set('Content-Type', 'image/png')
        .send(PNG_1X1)
        .expect(403);

      // Replacing the logo removes the previous file.
      await as(SELLER_A).put(api(`/seller/stores/${ids.storeA}/logo`)).set('Content-Type', 'image/png').send(PNG_1X1).expect(200);
      const files = await readdir(path.join(uploadDir, 'stores', ids.storeA));
      assert.equal(files.length, 1);
    });
  });

  // ------------------------------------------------------------------ products
  describe('products', () => {
    const product = (overrides = {}) => ({
      storeId: ids.storeA,
      categoryId: ids.women,
      name: "Ayollar ko'ylagi",
      description: 'Paxta matodan yozgi ko‘ylak',
      price: 250000,
      stock: 5,
      attributes: [{ name: "O'lcham", value: 'M' }],
      ...overrides,
    });

    it('creates draft products in own store only, ignoring client-sent images', async () => {
      const res = await as(SELLER_A)
        .post(api('/seller/products'))
        .send({ ...product(), images: [{ url: 'https://evil.example/x.png', publicId: 'x' }] })
        .expect(201);
      assert.equal(res.body.data.product.status, 'draft');
      assert.deepEqual(res.body.data.product.images, []);
      ids.dress = res.body.data.product.id;

      const foreign = await as(SELLER_B).post(api('/seller/products')).send(product()).expect(403);
      assert.equal(foreign.body.error.code, 'STORE_FORBIDDEN');
      const suspended = await as(SELLER_B).post(api('/seller/products')).send(product({ storeId: ids.storeB })).expect(403);
      assert.equal(suspended.body.error.code, 'STORE_SUSPENDED');
    });

    it('validates prices and status rules', async () => {
      const oldPrice = await as(SELLER_A).post(api('/seller/products')).send(product({ oldPrice: 100 })).expect(400);
      assert.equal(oldPrice.body.error.code, 'INVALID_OLD_PRICE');
      const free = await as(SELLER_A).post(api('/seller/products')).send(product({ price: 0, status: 'active' })).expect(400);
      assert.equal(free.body.error.code, 'INVALID_PRICE');
      await as(SELLER_A).post(api('/seller/products')).send(product({ price: 10.5 })).expect(400);
      await as(SELLER_A).post(api('/seller/products')).send(product({ stock: -1 })).expect(400);
      await as(SELLER_A).post(api('/seller/products')).send(product({ categoryId: ids.sport })).expect(400);
    });

    it('drafts are not public; active products of active stores are', async () => {
      let list = await request(app).get(api('/products')).expect(200);
      assert.equal(list.body.meta.total, 0);
      await request(app).get(api(`/products/${ids.dress}`)).expect(404);

      await as(SELLER_A).patch(api(`/seller/products/${ids.dress}`)).send({ status: 'active', oldPrice: 300000 }).expect(200);
      list = await request(app).get(api('/products')).expect(200);
      assert.equal(list.body.meta.total, 1);
      const one = await request(app).get(api(`/products/${ids.dress}`)).expect(200);
      assert.equal(one.body.data.product.store.slug, 'malika-moda');
      assert.equal(one.body.data.product.oldPrice, 300000);
      assert.equal(one.body.data.product.status, undefined);
    });

    it('filters, searches and sorts the public catalog', async () => {
      for (const [name, price, stock, categoryId] of [
        ['Erkaklar shimi', 180000, 0, ids.clothing],
        ['Smartfon Samsung', 3500000, 3, ids.phones],
        ['Smartfon qopqog‘i', 50000, 10, ids.phones],
      ]) {
        await as(SELLER_A).post(api('/seller/products')).send(product({ name, price, stock, categoryId, status: 'active' })).expect(201);
      }

      const byParent = await request(app).get(api(`/products?categoryId=${ids.clothing}`)).expect(200);
      assert.equal(byParent.body.meta.total, 2, 'parent category includes subcategories');

      const range = await request(app).get(api('/products?minPrice=100000&maxPrice=1000000&sort=price_asc')).expect(200);
      assert.deepEqual(range.body.data.products.map((p) => p.price), [180000, 250000]);

      const inStock = await request(app).get(api('/products?inStock=true')).expect(200);
      assert.ok(inStock.body.data.products.every((p) => p.inStock));
      assert.equal(inStock.body.meta.total, 3);

      const search = await request(app).get(api('/products?q=smartfon')).expect(200);
      assert.equal(search.body.meta.total, 2);

      const byStore = await request(app).get(api('/products?storeSlug=malika-moda&limit=2&page=2')).expect(200);
      assert.equal(byStore.body.meta.total, 4);
      assert.equal(byStore.body.data.products.length, 2);
      assert.equal(byStore.body.meta.totalPages, 2);

      const unknownStore = await request(app).get(api('/products?storeSlug=yoq')).expect(200);
      assert.equal(unknownStore.body.meta.total, 0);

      await request(app).get(api('/products?minPrice=5&maxPrice=1')).expect(400);
      await request(app).get(api('/products?limit=500')).expect(400);
    });

    it('products of suspended stores disappear from the public catalog', async () => {
      await as(ADMIN).patch(api(`/admin/stores/${ids.storeA}/status`)).send({ status: 'suspended', reason: 'Tekshiruv' }).expect(200);
      const list = await request(app).get(api('/products')).expect(200);
      assert.equal(list.body.meta.total, 0);
      await request(app).get(api(`/products/${ids.dress}`)).expect(404);
      await as(ADMIN).patch(api(`/admin/stores/${ids.storeA}/status`)).send({ status: 'active' }).expect(200);
    });

    it('only the owner can read or edit a product; storeId cannot change', async () => {
      await as(SELLER_B).get(api(`/seller/products/${ids.dress}`)).expect(403);
      await as(SELLER_B).patch(api(`/seller/products/${ids.dress}`)).send({ price: 1 }).expect(403);
      await as(SELLER_B).get(api(`/seller/products?storeId=${ids.storeA}`)).expect(403);

      const res = await as(SELLER_A)
        .patch(api(`/seller/products/${ids.dress}`))
        .send({ stock: 12, price: 240000, storeId: ids.storeB })
        .expect(200);
      assert.equal(res.body.data.product.stock, 12);
      assert.equal(res.body.data.product.storeId, ids.storeA);

      const own = await as(SELLER_A).get(api(`/seller/products?storeId=${ids.storeA}&status=active`)).expect(200);
      assert.equal(own.body.meta.total, 4);
    });

    it('manages product images with an atomic limit of 8', async () => {
      const upload = () =>
        as(SELLER_A).post(api(`/seller/products/${ids.dress}/images`)).set('Content-Type', 'image/png').send(PNG_1X1);

      for (let i = 0; i < 6; i += 1) await upload().expect(201);
      // 3 concurrent uploads with 2 slots left: exactly 2 succeed.
      const results = await Promise.all([upload(), upload(), upload()]);
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 409]);

      const stored = await Product.findById(ids.dress).lean();
      assert.equal(stored.images.length, 8);
      const files = await readdir(path.join(uploadDir, 'products', ids.dress));
      assert.equal(files.length, 8, 'rejected upload was cleaned up');

      await as(SELLER_B).post(api(`/seller/products/${ids.dress}/images`)).set('Content-Type', 'image/png').send(PNG_1X1).expect(403);

      const imageId = stored.images[0]._id.toString();
      await as(SELLER_B).delete(api(`/seller/products/${ids.dress}/images/${imageId}`)).expect(403);
      const removed = await as(SELLER_A).delete(api(`/seller/products/${ids.dress}/images/${imageId}`)).expect(200);
      assert.equal(removed.body.data.product.images.length, 7);
      assert.equal((await readdir(path.join(uploadDir, 'products', ids.dress))).length, 7);
      await as(SELLER_A).delete(api(`/seller/products/${ids.dress}/images/${imageId}`)).expect(404);
    });
  });

  // ---------------------------------------------------------------- admin/users
  describe('admin users', () => {
    it('reports admin permission in /users/me', async () => {
      const admin = await as(ADMIN).get(api('/users/me')).expect(200);
      assert.equal(admin.body.data.permissions.isAdmin, true);
      const seller = await as(SELLER_A).get(api('/users/me')).expect(200);
      assert.equal(seller.body.data.permissions.isAdmin, false);
    });

    it('admin blocks and unblocks users; safeguards apply', async () => {
      const customer = await as(CUSTOMER).get(api('/users/me')).expect(200);
      const customerId = customer.body.data.user.id;
      const adminMe = await as(ADMIN).get(api('/users/me')).expect(200);

      await as(SELLER_A).patch(api(`/admin/users/${customerId}/block`)).send({ isBlocked: true }).expect(403);
      await as(ADMIN).patch(api(`/admin/users/${customerId}/block`)).send({ isBlocked: true }).expect(200);
      const blocked = await as(CUSTOMER).get(api('/users/me')).expect(403);
      assert.equal(blocked.body.error.code, 'USER_BLOCKED');

      await as(ADMIN).patch(api(`/admin/users/${customerId}/block`)).send({ isBlocked: false }).expect(200);
      await as(CUSTOMER).get(api('/users/me')).expect(200);

      const self = await as(ADMIN).patch(api(`/admin/users/${adminMe.body.data.user.id}/block`)).send({ isBlocked: true }).expect(403);
      assert.equal(self.body.error.code, 'CANNOT_BLOCK_SELF');
    });
  });
});
