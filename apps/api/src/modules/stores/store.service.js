import { randomBytes } from 'node:crypto';
import { Store } from './store.model.js';
import { AppError } from '../../utils/app-error.js';
import { slugify } from '../../utils/text.js';
import { buildPageMeta, toSkipLimit } from '../../utils/pagination.js';
import { assertActiveCategories } from '../categories/category.service.js';
import { removeStoredFileQuietly } from '../media/safe-remove.js';
import { enqueueStoreStatus, signalNotificationsQueued } from '../notifications/notification.service.js';

const SLUG_ATTEMPTS = 5;

export function toPublicStore(store) {
  return {
    id: store._id.toString(),
    name: store.name,
    slug: store.slug,
    description: store.description ?? null,
    logoUrl: store.logo?.url ?? null,
    phone: store.phone,
    categoryIds: store.categoryIds.map(String),
    address: store.address,
    delivery: store.delivery,
    createdAt: store.createdAt,
  };
}

/** Owner/admin view: includes moderation fields. */
export function toOwnerStore(store) {
  return {
    ...toPublicStore(store),
    ownerId: store.ownerId.toString(),
    status: store.status,
    statusReason: store.statusReason ?? null,
    updatedAt: store.updatedAt,
  };
}

/**
 * Loads a store and verifies the user owns it.
 * 404 when it does not exist, 403 when it belongs to someone else.
 */
export async function getOwnedStoreOrThrow(storeId, user) {
  const store = await Store.findById(storeId);
  if (!store) throw AppError.notFound('Store not found', 'STORE_NOT_FOUND');
  if (!store.ownerId.equals(user._id)) {
    throw AppError.forbidden('You do not own this store', 'STORE_FORBIDDEN');
  }
  return store;
}

/** Suspended stores are read-only for their owners. */
export function assertStoreWritable(store) {
  if (store.status === 'suspended') {
    throw AppError.forbidden('This store is suspended and cannot be modified', 'STORE_SUSPENDED');
  }
}

/** Ids of all active stores (used to scope public product listings). */
export async function getActiveStoreIds() {
  return Store.distinct('_id', { status: 'active' });
}

export async function findActiveStoreBySlug(slug) {
  return Store.findOne({ slug, status: 'active' }).lean();
}

/**
 * @param {{ storage: object, maxStoresPerOwner: number }} deps
 */
export function createStoreService({ storage, maxStoresPerOwner }) {
  async function createStore(owner, input) {
    const owned = await Store.countDocuments({ ownerId: owner._id });
    if (owned >= maxStoresPerOwner) {
      throw AppError.conflict(`You can own at most ${maxStoresPerOwner} stores`, 'STORE_LIMIT_REACHED');
    }
    await assertActiveCategories(input.categoryIds);

    const baseSlug = slugify(input.name, 60) || 'store';
    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${randomBytes(3).toString('hex')}`;
      try {
        const store = await Store.create({ ...input, ownerId: owner._id, slug, status: 'pending' });
        return toOwnerStore(store);
      } catch (error) {
        if (error?.code === 11000 && error.keyPattern?.slug) continue;
        throw error;
      }
    }
    throw AppError.conflict('Could not generate a unique store address, try another name', 'STORE_SLUG_CONFLICT');
  }

  async function listOwnStores(owner) {
    const stores = await Store.find({ ownerId: owner._id }).sort({ createdAt: -1 }).lean();
    return stores.map(toOwnerStore);
  }

  async function getOwnStore(storeId, owner) {
    return toOwnerStore(await getOwnedStoreOrThrow(storeId, owner));
  }

  async function updateOwnStore(storeId, owner, patch) {
    const store = await getOwnedStoreOrThrow(storeId, owner);
    assertStoreWritable(store);
    if (patch.categoryIds) await assertActiveCategories(patch.categoryIds);
    // Slug is stable (shared links) even when the name changes.
    store.set(patch);
    await store.save();
    return toOwnerStore(store);
  }

  async function setLogo(storeId, owner, image) {
    const store = await getOwnedStoreOrThrow(storeId, owner);
    assertStoreWritable(store);

    const uploaded = await storage.upload(image.buffer, { folder: `stores/${store._id}`, ext: image.ext, mime: image.mime });
    const previous = store.logo?.publicId;
    try {
      store.logo = uploaded;
      await store.save();
    } catch (error) {
      await removeStoredFileQuietly(storage, uploaded.publicId);
      throw error;
    }
    if (previous) await removeStoredFileQuietly(storage, previous);
    return toOwnerStore(store);
  }

  async function listPublicStores({ q, categoryId, page, limit }) {
    const filter = { status: 'active' };
    if (categoryId) filter.categoryIds = categoryId;
    if (q) filter.$text = { $search: q };
    const sort = q ? { score: { $meta: 'textScore' }, createdAt: -1 } : { createdAt: -1 };
    const { skip } = toSkipLimit({ page, limit });
    const [stores, total] = await Promise.all([
      Store.find(filter).sort(sort).skip(skip).limit(limit).lean(),
      Store.countDocuments(filter),
    ]);
    return { stores: stores.map(toPublicStore), meta: buildPageMeta({ page, limit }, total) };
  }

  async function getPublicStore(slug) {
    const store = await findActiveStoreBySlug(slug);
    if (!store) throw AppError.notFound('Store not found', 'STORE_NOT_FOUND');
    return toPublicStore(store);
  }

  async function adminListStores({ status, q, page, limit }) {
    const filter = {};
    if (status) filter.status = status;
    if (q) filter.$text = { $search: q };
    const { skip } = toSkipLimit({ page, limit });
    const [stores, total] = await Promise.all([
      Store.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Store.countDocuments(filter),
    ]);
    return { stores: stores.map(toOwnerStore), meta: buildPageMeta({ page, limit }, total) };
  }

  async function adminSetStatus(storeId, { status, reason }) {
    const previous = await Store.findById(storeId, { status: 1 }).lean();
    const store = await Store.findByIdAndUpdate(
      storeId,
      status === 'active' ? { $set: { status }, $unset: { statusReason: '' } } : { $set: { status, statusReason: reason } },
      { returnDocument: 'after', runValidators: true },
    );
    if (!store) throw AppError.notFound('Store not found', 'STORE_NOT_FOUND');
    if (previous && previous.status !== store.status) {
      await enqueueStoreStatus(store);
      signalNotificationsQueued();
    }
    return toOwnerStore(store);
  }

  return {
    createStore,
    listOwnStores,
    getOwnStore,
    updateOwnStore,
    setLogo,
    listPublicStores,
    getPublicStore,
    adminListStores,
    adminSetStatus,
  };
}
