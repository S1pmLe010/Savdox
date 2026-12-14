import mongoose from 'mongoose';
import { DELIVERY_METHODS, ORDER_STATUSES } from './order.status.js';

/** Immutable snapshot of a product at the moment of ordering. */
const orderItemSchema = new mongoose.Schema(
  {
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    imageUrl: { type: String, default: null },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const statusEventSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, required: true },
    by: { type: String, enum: ['customer', 'seller', 'system'], required: true },
    note: { type: String, maxlength: 500 },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, immutable: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, immutable: true },
    store: {
      // Snapshot so the order stays readable if the store changes later.
      name: { type: String, required: true },
      slug: { type: String, required: true },
      phone: { type: String, required: true },
    },
    items: {
      type: [orderItemSchema],
      immutable: true,
      validate: { validator: (items) => items.length > 0, message: 'An order needs at least one item' },
    },
    contact: {
      name: { type: String, required: true },
      phone: { type: String, required: true },
    },
    deliveryMethod: { type: String, enum: DELIVERY_METHODS, required: true, immutable: true },
    deliveryAddress: {
      type: new mongoose.Schema(
        {
          city: { type: String, required: true },
          district: String,
          street: String,
          landmark: String,
          location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }), default: undefined },
        },
        { _id: false },
      ),
      default: null,
    },
    subtotal: { type: Number, required: true, min: 0, immutable: true },
    deliveryFee: { type: Number, required: true, min: 0, immutable: true },
    total: { type: Number, required: true, min: 0, immutable: true },
    paymentMethod: { type: String, enum: ['cash'], default: 'cash', immutable: true },
    paymentStatus: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending' },
    statusHistory: { type: [statusEventSchema], default: [] },
    customerNote: { type: String, trim: true, maxlength: 500 },
    cancelReason: { type: String, trim: true, maxlength: 500 },
    /** Client-generated key that makes checkout retries safe (unique per customer). */
    idempotencyKey: { type: String, required: true, immutable: true },
  },
  { timestamps: true, versionKey: false },
);

orderSchema.index({ orderNumber: 1 }, { unique: true });
orderSchema.index({ customerId: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ storeId: 1, status: 1, createdAt: -1 });

export const Order = mongoose.models.Order ?? mongoose.model('Order', orderSchema);
