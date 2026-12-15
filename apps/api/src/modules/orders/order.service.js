import mongoose from 'mongoose';
import { Order } from './order.model.js';
import { Cart } from '../cart/cart.model.js';
import { Product } from '../products/product.model.js';
import { Store } from '../stores/store.model.js';
import { AppError } from '../../utils/app-error.js';
import { buildPageMeta, toSkipLimit } from '../../utils/pagination.js';
import { supportsTransactions } from '../../config/database.js';
import { getOwnedStoreOrThrow } from '../stores/store.service.js';
import { calculateTotals, isDeliveryMethodEnabled } from './order.pricing.js';
import { canCustomerCancel, checkSellerTransition } from './order.status.js';
import { generateOrderNumber } from './order.number.js';
import {
  enqueueOrderCancelledByCustomer,
  enqueueOrderCreated,
  enqueueOrderStatus,
  signalNotificationsQueued,
} from '../notifications/notification.service.js';

const ORDER_NUMBER_ATTEMPTS = 3;

export function toOrderView(order) {
  return {
    id: order._id.toString(),
    orderNumber: order.orderNumber,
    customerId: order.customerId.toString(),
    store: { id: order.storeId.toString(), ...pick(order.store, ['name', 'slug', 'phone']) },
    items: order.items.map((item) => ({
      productId: item.productId.toString(),
      name: item.name,
      imageUrl: item.imageUrl ?? null,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
    contact: pick(order.contact, ['name', 'phone']),
    deliveryMethod: order.deliveryMethod,
    deliveryAddress: order.deliveryAddress ?? null,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    statusHistory: order.statusHistory.map((e) => ({ status: e.status, at: e.at, by: e.by, note: e.note ?? null })),
    customerNote: order.customerNote ?? null,
    cancelReason: order.cancelReason ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function pick(source, keys) {
  return Object.fromEntries(keys.map((k) => [k, source?.[k] ?? null]));
}

function historyEvent(status, by, note) {
  return { status, at: new Date(), by, ...(note && { note }) };
}

let transactionsSupported;
async function assertTransactionsSupported() {
  transactionsSupported ??= await supportsTransactions();
  if (!transactionsSupported) {
    throw new AppError(
      503,
      'TRANSACTIONS_UNAVAILABLE',
      'Ordering is unavailable: the database does not support transactions (a replica set is required)',
    );
  }
}

/** Runs fn in a MongoDB transaction (retried automatically on transient errors). */
function inTransaction(fn) {
  return mongoose.connection.transaction(fn);
}

/**
 * Checkout. Everything happens in ONE transaction:
 *   1. read the cart,  2. read current products and the store,
 *   3. verify store/products/delivery,  4. compute prices on the server,
 *   5. decrement stock with a conditional update (never below 0),
 *   6. create the order with product snapshots,  7. clear the cart.
 * Any failure rolls everything back. Concurrent orders that compete for the
 * same stock hit write conflicts; the transaction is retried and the
 * conditional decrement then fails cleanly with INSUFFICIENT_STOCK.
 *
 * Idempotency: (customerId, idempotencyKey) is unique. Repeating a request
 * with the same key returns the original order instead of creating another.
 */
export async function checkout(user, { idempotencyKey, deliveryMethod, deliveryAddress, contactPhone, customerNote }) {
  const previous = await Order.findOne({ customerId: user._id, idempotencyKey });
  if (previous) return { order: toOrderView(previous), replayed: true };

  const phone = contactPhone ?? user.phone;
  if (!phone) {
    throw AppError.badRequest('A contact phone number is required', undefined, 'PHONE_REQUIRED');
  }
  await assertTransactionsSupported();

  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await inTransaction((session) =>
        placeOrder(session, user, { idempotencyKey, deliveryMethod, deliveryAddress, phone, customerNote }),
      );
      if (!result.replayed) signalNotificationsQueued();
      return { order: toOrderView(result.order), replayed: result.replayed };
    } catch (error) {
      if (error?.code === 11000 && error.keyPattern?.orderNumber && attempt < ORDER_NUMBER_ATTEMPTS) continue;
      // A concurrent request with the same key may have committed first (its
      // cart clearing then makes this one fail, e.g. with CART_EMPTY, or the
      // unique index rejects the duplicate): answer with that order.
      const winner = await Order.findOne({ customerId: user._id, idempotencyKey });
      if (winner) return { order: toOrderView(winner), replayed: true };
      throw error;
    }
  }
}

async function placeOrder(session, user, { idempotencyKey, deliveryMethod, deliveryAddress, phone, customerNote }) {
  // Re-checked inside the transaction: a retried transaction sees orders
  // committed by concurrent requests with the same key.
  const existing = await Order.findOne({ customerId: user._id, idempotencyKey }).session(session);
  if (existing) return { order: existing, replayed: true };

  const cart = await Cart.findOne({ userId: user._id }).session(session);
  if (!cart || cart.items.length === 0) throw AppError.badRequest('Your cart is empty', undefined, 'CART_EMPTY');

  const store = await Store.findById(cart.storeId).session(session);
  if (!store || store.status !== 'active') {
    throw AppError.conflict('This store is not accepting orders right now', 'STORE_UNAVAILABLE');
  }
  if (!isDeliveryMethodEnabled(store.delivery, deliveryMethod)) {
    throw AppError.badRequest('This store does not offer the selected delivery method', undefined, 'DELIVERY_METHOD_UNAVAILABLE');
  }

  const products = await Product.find({ _id: { $in: cart.items.map((i) => i.productId) } }).session(session);
  const byId = new Map(products.map((p) => [p._id.toString(), p]));

  const unavailable = cart.items
    .map((item) => ({ item, product: byId.get(item.productId.toString()) }))
    .filter(({ product }) => !product || product.status !== 'active' || !product.storeId.equals(cart.storeId))
    .map(({ item }) => ({ productId: item.productId.toString() }));
  if (unavailable.length > 0) {
    throw AppError.conflict('Some products in your cart are no longer available', 'PRODUCT_UNAVAILABLE', unavailable);
  }

  // Atomic, conditional stock reservation: never lets stock go below zero.
  for (const item of cart.items) {
    const result = await Product.updateOne(
      { _id: item.productId, storeId: cart.storeId, status: 'active', stock: { $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
      { session },
    );
    if (result.modifiedCount !== 1) {
      const product = byId.get(item.productId.toString());
      throw AppError.conflict(`Not enough stock for "${product.name}"`, 'INSUFFICIENT_STOCK', {
        productId: item.productId.toString(),
        requested: item.quantity,
        available: product.stock,
      });
    }
  }

  const lines = cart.items.map((item) => {
    const product = byId.get(item.productId.toString());
    return {
      productId: product._id,
      name: product.name,
      imageUrl: product.images?.[0]?.url ?? null,
      unitPrice: product.price,
      quantity: item.quantity,
      lineTotal: product.price * item.quantity,
    };
  });
  const totals = calculateTotals(lines, { deliveryMethod, delivery: store.delivery });

  const [order] = await Order.create(
    [
      {
        orderNumber: generateOrderNumber(),
        customerId: user._id,
        storeId: store._id,
        store: { name: store.name, slug: store.slug, phone: store.phone },
        items: lines,
        contact: { name: [user.firstName, user.lastName].filter(Boolean).join(' '), phone },
        deliveryMethod,
        deliveryAddress: deliveryMethod === 'seller_delivery' ? deliveryAddress : null,
        ...totals,
        paymentMethod: 'cash',
        paymentStatus: 'unpaid',
        status: 'pending',
        statusHistory: [historyEvent('pending', 'customer')],
        customerNote,
        idempotencyKey,
      },
    ],
    { session },
  );

  // Clear the cart only as part of the successful transaction.
  await Cart.updateOne({ _id: cart._id }, { $set: { items: [], storeId: null }, $inc: { __v: 1 } }, { session });
  // Notify the seller: queued in the same transaction, delivered by the worker.
  await enqueueOrderCreated(session, order, store);
  return { order, replayed: false };
}

/**
 * Cancels an order that is still in `fromStatus` and restores stock, in one
 * transaction. The status condition makes double cancellation impossible:
 * only one request can move the order out of `fromStatus`, so stock is
 * restored exactly once.
 */
async function cancelOrder(orderId, { fromStatus, by, reason }) {
  await assertTransactionsSupported();
  const cancelled = await inTransaction(async (session) => {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, status: fromStatus },
      {
        $set: { status: 'cancelled', ...(reason && { cancelReason: reason }) },
        $push: { statusHistory: historyEvent('cancelled', by, reason) },
      },
      { session, returnDocument: 'after' },
    );
    if (!order) throw AppError.conflict('The order status has changed, please reload it', 'ORDER_STATUS_CHANGED');
    for (const item of order.items) {
      await Product.updateOne({ _id: item.productId }, { $inc: { stock: item.quantity } }, { session });
    }
    if (by === 'customer') {
      const store = await Store.findById(order.storeId, { ownerId: 1 }).session(session);
      if (store) await enqueueOrderCancelledByCustomer(session, order, store, { reason });
    } else {
      await enqueueOrderStatus(session, order, { reason });
    }
    return order;
  });
  signalNotificationsQueued();
  return cancelled;
}

async function getCustomerOrderOrThrow(orderId, user) {
  const order = await Order.findById(orderId);
  if (!order) throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');
  if (!order.customerId.equals(user._id)) throw AppError.forbidden('This is not your order', 'ORDER_FORBIDDEN');
  return order;
}

async function getSellerOrderOrThrow(orderId, user) {
  const order = await Order.findById(orderId);
  if (!order) throw AppError.notFound('Order not found', 'ORDER_NOT_FOUND');
  await getOwnedStoreOrThrow(order.storeId, user); // 403 STORE_FORBIDDEN for other sellers
  return order;
}

// ------------------------------------------------------------------ customer

export async function listMyOrders(user, { status, page, limit }) {
  const filter = { customerId: user._id, ...(status && { status }) };
  const { skip } = toSkipLimit({ page, limit });
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  return { orders: orders.map(toOrderView), meta: buildPageMeta({ page, limit }, total) };
}

export async function getMyOrder(user, orderId) {
  return toOrderView(await getCustomerOrderOrThrow(orderId, user));
}

export async function cancelMyOrder(user, orderId, { reason }) {
  const order = await getCustomerOrderOrThrow(orderId, user);
  if (!canCustomerCancel(order.status)) {
    throw AppError.conflict(
      'This order can no longer be cancelled; please contact the store',
      'ORDER_NOT_CANCELLABLE',
    );
  }
  return toOrderView(await cancelOrder(order._id, { fromStatus: order.status, by: 'customer', reason }));
}

// -------------------------------------------------------------------- seller

export async function listSellerOrders(user, { storeId, status, page, limit }) {
  await getOwnedStoreOrThrow(storeId, user);
  const filter = { storeId, ...(status && { status }) };
  const { skip } = toSkipLimit({ page, limit });
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  return { orders: orders.map(toOrderView), meta: buildPageMeta({ page, limit }, total) };
}

export async function getSellerOrder(user, orderId) {
  return toOrderView(await getSellerOrderOrThrow(orderId, user));
}

export async function updateSellerOrderStatus(user, orderId, { status: to, reason }) {
  const order = await getSellerOrderOrThrow(orderId, user);
  const check = checkSellerTransition({ from: order.status, to, deliveryMethod: order.deliveryMethod });
  if (!check.ok) throw AppError.conflict(check.reason, 'INVALID_STATUS_TRANSITION');

  if (to === 'cancelled') {
    return toOrderView(await cancelOrder(order._id, { fromStatus: order.status, by: 'seller', reason }));
  }

  // Conditional on the current status so concurrent updates cannot both apply.
  // The customer notification is queued in the same transaction.
  await assertTransactionsSupported();
  const updated = await inTransaction(async (session) => {
    const result = await Order.findOneAndUpdate(
      { _id: order._id, status: order.status },
      {
        $set: { status: to, ...(to === 'completed' && { paymentStatus: 'paid' }) },
        $push: { statusHistory: historyEvent(to, 'seller', reason) },
      },
      { session, returnDocument: 'after' },
    );
    if (!result) throw AppError.conflict('The order status has changed, please reload it', 'ORDER_STATUS_CHANGED');
    await enqueueOrderStatus(session, result, { reason });
    return result;
  });
  signalNotificationsQueued();
  return toOrderView(updated);
}
