import mongoose from 'mongoose';
import { Cart, MAX_CART_ITEMS, MAX_ITEM_QUANTITY } from './cart.model.js';
import { Product } from '../products/product.model.js';
import { Store } from '../stores/store.model.js';
import { AppError } from '../../utils/app-error.js';

const MAX_ATTEMPTS = 4;

/** Retries a read-modify-write when another request changed the cart first. */
async function withCartRetry(operation) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const retryable = error instanceof mongoose.Error.VersionError || (error?.code === 11000 && error.keyPattern?.userId);
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        if (retryable) throw AppError.conflict('The cart was modified concurrently, please retry', 'CART_CONFLICT');
        throw error;
      }
    }
  }
}

async function loadOrCreateCart(userId) {
  return (await Cart.findOne({ userId })) ?? new Cart({ userId, storeId: null, items: [] });
}

/** Product must be active and belong to an active store. */
async function getPurchasableProduct(productId) {
  const product = await Product.findOne({ _id: productId, status: 'active' }).lean();
  if (!product) throw AppError.notFound('Product not found or not available', 'PRODUCT_NOT_FOUND');
  const storeActive = await Store.exists({ _id: product.storeId, status: 'active' });
  if (!storeActive) throw AppError.notFound('Product not found or not available', 'PRODUCT_NOT_FOUND');
  return product;
}

function assertStock(product, quantity) {
  if (quantity > product.stock) {
    throw AppError.conflict('Not enough stock for the requested quantity', 'INSUFFICIENT_STOCK', {
      productId: product._id.toString(),
      available: product.stock,
    });
  }
}

/**
 * Cart view with LIVE product data. Items that can no longer be bought are
 * kept (so the user sees what changed) but flagged `available: false`.
 */
export async function buildCartView(cart) {
  if (!cart || cart.items.length === 0) {
    return { storeId: null, store: null, items: [], itemCount: 0, subtotal: 0, isCheckoutReady: false };
  }
  const [products, store] = await Promise.all([
    Product.find({ _id: { $in: cart.items.map((i) => i.productId) } }).lean(),
    Store.findById(cart.storeId).lean(),
  ]);
  const byId = new Map(products.map((p) => [p._id.toString(), p]));
  const storeActive = store?.status === 'active';

  let subtotal = 0;
  const items = cart.items.map((item) => {
    const product = byId.get(item.productId.toString());
    let unavailableReason = null;
    if (!product || product.status !== 'active') unavailableReason = 'PRODUCT_UNAVAILABLE';
    else if (!storeActive) unavailableReason = 'STORE_UNAVAILABLE';
    else if (product.stock < item.quantity) unavailableReason = 'INSUFFICIENT_STOCK';

    const lineTotal = product ? product.price * item.quantity : 0;
    if (!unavailableReason) subtotal += lineTotal;
    return {
      productId: item.productId.toString(),
      quantity: item.quantity,
      name: product?.name ?? null,
      imageUrl: product?.images?.[0]?.url ?? null,
      unitPrice: product?.price ?? null,
      lineTotal,
      stock: product?.stock ?? 0,
      available: !unavailableReason,
      unavailableReason,
    };
  });

  return {
    storeId: cart.storeId.toString(),
    store: store ? { id: store._id.toString(), name: store.name, slug: store.slug, logoUrl: store.logo?.url ?? null } : null,
    items,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    subtotal,
    isCheckoutReady: items.every((i) => i.available),
  };
}

export async function getCart(user) {
  return buildCartView(await Cart.findOne({ userId: user._id }));
}

/**
 * Adds a product (or increases its quantity). Enforces the single-store rule:
 * a product from another store returns 409 CART_STORE_CONFLICT unless the
 * client explicitly sends replaceCart=true.
 */
export async function addItem(user, { productId, quantity, replaceCart }) {
  const product = await getPurchasableProduct(productId);

  return withCartRetry(async () => {
    const cart = await loadOrCreateCart(user._id);
    const otherStore = cart.items.length > 0 && cart.storeId && !cart.storeId.equals(product.storeId);

    if (otherStore && !replaceCart) {
      throw AppError.conflict('Your cart contains products from another store', 'CART_STORE_CONFLICT', {
        cartStoreId: cart.storeId.toString(),
        productStoreId: product.storeId.toString(),
      });
    }
    if (otherStore || cart.items.length === 0) {
      cart.items = [];
      cart.storeId = product.storeId;
    }

    const existing = cart.items.find((i) => i.productId.equals(product._id));
    const newQuantity = (existing?.quantity ?? 0) + quantity;
    if (newQuantity > MAX_ITEM_QUANTITY) {
      throw AppError.badRequest(`Quantity cannot exceed ${MAX_ITEM_QUANTITY}`, undefined, 'QUANTITY_TOO_LARGE');
    }
    assertStock(product, newQuantity);

    if (existing) existing.quantity = newQuantity;
    else {
      if (cart.items.length >= MAX_CART_ITEMS) {
        throw AppError.conflict(`A cart can hold at most ${MAX_CART_ITEMS} different products`, 'CART_FULL');
      }
      cart.items.push({ productId: product._id, quantity });
    }
    await cart.save();
    return buildCartView(cart);
  });
}

export async function updateItemQuantity(user, productId, quantity) {
  return withCartRetry(async () => {
    const cart = await Cart.findOne({ userId: user._id });
    const item = cart?.items.find((i) => i.productId.equals(productId));
    if (!item) throw AppError.notFound('Product is not in the cart', 'CART_ITEM_NOT_FOUND');
    assertStock(await getPurchasableProduct(productId), quantity);
    item.quantity = quantity;
    await cart.save();
    return buildCartView(cart);
  });
}

export async function removeItem(user, productId) {
  return withCartRetry(async () => {
    const cart = await Cart.findOne({ userId: user._id });
    const index = cart ? cart.items.findIndex((i) => i.productId.equals(productId)) : -1;
    if (index === -1) throw AppError.notFound('Product is not in the cart', 'CART_ITEM_NOT_FOUND');
    cart.items.splice(index, 1);
    if (cart.items.length === 0) cart.storeId = null;
    await cart.save();
    return buildCartView(cart);
  });
}

export async function clearCart(user) {
  await Cart.updateOne({ userId: user._id }, { $set: { items: [], storeId: null }, $inc: { __v: 1 } });
  return buildCartView(null);
}
