import mongoose from 'mongoose';

export const PRODUCT_STATUSES = ['active', 'draft', 'archived'];
export const MAX_PRODUCT_IMAGES = 8;

const productImageSchema = new mongoose.Schema({
  url: { type: String, required: true },
  publicId: { type: String, required: true },
});

const attributeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    value: { type: String, required: true, trim: true, maxlength: 200 },
  },
  { _id: false },
);

/**
 * Prices are integers in UZS. `stock` can never be negative; in Phase 3 it is
 * decremented with conditional atomic updates inside order transactions.
 */
const productSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, immutable: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 5000 },
    images: {
      type: [productImageSchema],
      validate: { validator: (images) => images.length <= MAX_PRODUCT_IMAGES, message: 'Too many images' },
    },
    price: { type: Number, required: true, min: 0, validate: Number.isInteger },
    oldPrice: { type: Number, min: 0, default: null, validate: (v) => v === null || Number.isInteger(v) },
    stock: { type: Number, required: true, min: 0, default: 0, validate: Number.isInteger },
    attributes: {
      type: [attributeSchema],
      validate: { validator: (attrs) => attrs.length <= 30, message: 'Too many attributes' },
    },
    status: { type: String, enum: PRODUCT_STATUSES, default: 'draft' },
  },
  { timestamps: true, versionKey: false },
);

productSchema.index({ storeId: 1, status: 1, createdAt: -1 });
productSchema.index({ status: 1, categoryId: 1, price: 1 });
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index(
  { name: 'text', description: 'text' },
  { default_language: 'none', weights: { name: 5, description: 1 } },
);

export const Product = mongoose.models.Product ?? mongoose.model('Product', productSchema);
