import mongoose from 'mongoose';

export const MAX_CART_ITEMS = 50;
export const MAX_ITEM_QUANTITY = 999;

const cartItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    quantity: { type: Number, required: true, min: 1, max: MAX_ITEM_QUANTITY, validate: Number.isInteger },
  },
  { _id: false },
);

/**
 * One cart per user. A cart holds products of ONE store only (`storeId`);
 * the rule is enforced by the cart service. Prices are never stored here —
 * they are always read from products (and computed again at checkout).
 *
 * `optimisticConcurrency` makes concurrent read-modify-write updates of the
 * same cart fail with a VersionError instead of silently losing an update;
 * the service retries them.
 */
const cartSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', default: null },
    items: {
      type: [cartItemSchema],
      validate: { validator: (items) => items.length <= MAX_CART_ITEMS, message: 'Too many items in cart' },
    },
  },
  { timestamps: true, optimisticConcurrency: true },
);

cartSchema.index({ userId: 1 }, { unique: true });

export const Cart = mongoose.models.Cart ?? mongoose.model('Cart', cartSchema);
