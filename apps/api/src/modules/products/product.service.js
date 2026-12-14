import { Product, MAX_PRODUCT_IMAGES } from './product.model.js';
import { Store } from '../stores/store.model.js';
import { AppError } from '../../utils/app-error.js';
import { buildPageMeta, toSkipLimit } from '../../utils/pagination.js';
import { assertActiveCategories, getCategoryWithChildrenIds } from '../categories/category.service.js';
import {
  assertStoreWritable,
  findActiveStoreBySlug,
  getActiveStoreIds,
  getOwnedStoreOrThrow,
} from '../stores/store.service.js';
import { removeStoredFileQuietly } from '../media/safe-remove.js';

export function toPublicProduct(product) {
  return {
    id: product._id.toString(),
    storeId: product.storeId.toString(),
    categoryId: product.categoryId.toString(),
    name: product.name,
    description: product.description ?? null,
    images: product.images.map((image) => ({ id: image._id.toString(), url: image.url })),
    price: product.price,
    oldPrice: product.oldPrice ?? null,
    stock: product.stock,
    inStock: product.stock > 0,
    attributes: product.attributes ?? [],
    createdAt: product.createdAt,
  };
}

export function toSellerProduct(product) {
  return { ...toPublicProduct(product), status: product.status, updatedAt: product.updatedAt };
}

/** Cross-field rules evaluated on the final (merged) product values. */
function assertPricingAndStatus({ price, oldPrice, status }) {
  if (oldPrice !== null && oldPrice !== undefined && oldPrice <= price) {
    throw AppError.badRequest('oldPrice must be greater than price', undefined, 'INVALID_OLD_PRICE');
  }
  if (status === 'active' && price <= 0) {
    throw AppError.badRequest('An active product must have a price greater than 0', undefined, 'INVALID_PRICE');
  }
}

const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: -1 },
  relevance: { score: { $meta: 'textScore' }, _id: -1 },
};

/** @param {{ storage: object }} deps */
export function createProductService({ storage }) {
  /** Loads a product and verifies the user owns its store. */
  async function getOwnedProductOrThrow(productId, user) {
    const product = await Product.findById(productId);
    if (!product) throw AppError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    const store = await getOwnedStoreOrThrow(product.storeId, user);
    return { product, store };
  }

  async function createProduct(user, input) {
    const store = await getOwnedStoreOrThrow(input.storeId, user);
    assertStoreWritable(store);
    await assertActiveCategories([input.categoryId]);
    const data = { ...input, oldPrice: input.oldPrice ?? null, status: input.status ?? 'draft' };
    assertPricingAndStatus(data);
    const product = await Product.create({ ...data, storeId: store._id, images: [] });
    return toSellerProduct(product);
  }

  async function listSellerProducts(user, { storeId, status, q, page, limit }) {
    await getOwnedStoreOrThrow(storeId, user);
    const filter = { storeId };
    if (status) filter.status = status;
    if (q) filter.$text = { $search: q };
    const { skip } = toSkipLimit({ page, limit });
    const [products, total] = await Promise.all([
      Product.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      Product.countDocuments(filter),
    ]);
    return { products: products.map(toSellerProduct), meta: buildPageMeta({ page, limit }, total) };
  }

  async function getSellerProduct(user, productId) {
    const { product } = await getOwnedProductOrThrow(productId, user);
    return toSellerProduct(product);
  }

  async function updateSellerProduct(user, productId, patch) {
    const { product, store } = await getOwnedProductOrThrow(productId, user);
    assertStoreWritable(store);
    if (patch.categoryId) await assertActiveCategories([patch.categoryId]);
    assertPricingAndStatus({
      price: patch.price ?? product.price,
      oldPrice: patch.oldPrice !== undefined ? patch.oldPrice : product.oldPrice,
      status: patch.status ?? product.status,
    });
    product.set(patch);
    await product.save();
    return toSellerProduct(product);
  }

  async function addImage(user, productId, image) {
    const { product, store } = await getOwnedProductOrThrow(productId, user);
    assertStoreWritable(store);
    if (product.images.length >= MAX_PRODUCT_IMAGES) {
      throw AppError.conflict(`A product can have at most ${MAX_PRODUCT_IMAGES} images`, 'PRODUCT_IMAGE_LIMIT');
    }

    const uploaded = await storage.upload(image.buffer, {
      folder: `products/${product._id}`,
      ext: image.ext,
      mime: image.mime,
    });

    // Conditional push: concurrent uploads can never exceed the limit.
    let updated;
    try {
      updated = await Product.findOneAndUpdate(
        { _id: product._id, [`images.${MAX_PRODUCT_IMAGES - 1}`]: { $exists: false } },
        { $push: { images: uploaded } },
        { returnDocument: 'after' },
      );
    } catch (error) {
      await removeStoredFileQuietly(storage, uploaded.publicId);
      throw error;
    }
    if (!updated) {
      await removeStoredFileQuietly(storage, uploaded.publicId);
      throw AppError.conflict(`A product can have at most ${MAX_PRODUCT_IMAGES} images`, 'PRODUCT_IMAGE_LIMIT');
    }
    return toSellerProduct(updated);
  }

  async function removeImage(user, productId, imageId) {
    const { product, store } = await getOwnedProductOrThrow(productId, user);
    assertStoreWritable(store);
    const image = product.images.id(imageId);
    if (!image) throw AppError.notFound('Image not found', 'IMAGE_NOT_FOUND');
    const updated = await Product.findOneAndUpdate(
      { _id: product._id },
      { $pull: { images: { _id: image._id } } },
      { returnDocument: 'after' },
    );
    await removeStoredFileQuietly(storage, image.publicId);
    return toSellerProduct(updated);
  }

  /** Public catalog: only active products of active stores. */
  async function listPublicProducts({ q, categoryId, storeSlug, minPrice, maxPrice, inStock, sort, page, limit }) {
    const filter = { status: 'active' };

    if (storeSlug) {
      const store = await findActiveStoreBySlug(storeSlug);
      if (!store) return { products: [], meta: buildPageMeta({ page, limit }, 0) };
      filter.storeId = store._id;
    } else {
      filter.storeId = { $in: await getActiveStoreIds() };
    }
    if (categoryId) filter.categoryId = { $in: await getCategoryWithChildrenIds(categoryId) };
    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined) filter.price.$gte = minPrice;
      if (maxPrice !== undefined) filter.price.$lte = maxPrice;
    }
    if (inStock) filter.stock = { $gt: 0 };
    if (q) filter.$text = { $search: q };

    const order = SORTS[sort ?? (q ? 'relevance' : 'newest')];
    const { skip } = toSkipLimit({ page, limit });
    const [products, total] = await Promise.all([
      Product.find(filter).sort(order).skip(skip).limit(limit).lean(),
      Product.countDocuments(filter),
    ]);
    return { products: products.map(toPublicProduct), meta: buildPageMeta({ page, limit }, total) };
  }

  async function getPublicProduct(productId) {
    const product = await Product.findOne({ _id: productId, status: 'active' }).lean();
    const store = product && (await Store.findOne({ _id: product.storeId, status: 'active' }).lean());
    if (!product || !store) throw AppError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    return {
      ...toPublicProduct(product),
      store: { id: store._id.toString(), name: store.name, slug: store.slug, logoUrl: store.logo?.url ?? null },
    };
  }

  return {
    createProduct,
    listSellerProducts,
    getSellerProduct,
    updateSellerProduct,
    addImage,
    removeImage,
    listPublicProducts,
    getPublicProduct,
  };
}
