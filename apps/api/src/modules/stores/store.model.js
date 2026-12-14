import mongoose from 'mongoose';

export const STORE_STATUSES = ['pending', 'active', 'suspended'];

const imageSchema = new mongoose.Schema(
  { url: { type: String, required: true }, publicId: { type: String, required: true } },
  { _id: false },
);

const addressSchema = new mongoose.Schema(
  {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    district: { type: String, trim: true, maxlength: 80 },
    street: { type: String, trim: true, maxlength: 200 },
    landmark: { type: String, trim: true, maxlength: 200 },
    location: {
      type: new mongoose.Schema(
        { lat: { type: Number, min: -90, max: 90 }, lng: { type: Number, min: -180, max: 180 } },
        { _id: false },
      ),
      default: undefined,
    },
  },
  { _id: false },
);

/** Delivery is handled by the seller (MVP): seller delivery and/or pickup. */
const deliverySchema = new mongoose.Schema(
  {
    sellerDelivery: {
      enabled: { type: Boolean, default: false },
      fee: { type: Number, min: 0, default: 0 },
      freeFrom: { type: Number, min: 0 },
      note: { type: String, trim: true, maxlength: 300 },
    },
    pickup: {
      enabled: { type: Boolean, default: true },
    },
  },
  { _id: false },
);

const storeSchema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000 },
    logo: { type: imageSchema, default: null },
    phone: { type: String, required: true, trim: true, match: /^\+?[0-9]{7,15}$/ },
    categoryIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
      validate: { validator: (ids) => ids.length >= 1 && ids.length <= 5, message: 'A store needs 1-5 categories' },
    },
    address: { type: addressSchema, required: true },
    delivery: { type: deliverySchema, required: true },
    status: { type: String, enum: STORE_STATUSES, default: 'pending' },
    statusReason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, versionKey: false },
);

storeSchema.index({ slug: 1 }, { unique: true });
storeSchema.index({ ownerId: 1, createdAt: -1 });
storeSchema.index({ status: 1, categoryIds: 1, createdAt: -1 });
storeSchema.index({ name: 'text', description: 'text' }, { default_language: 'none', weights: { name: 5, description: 1 } });

export const Store = mongoose.models.Store ?? mongoose.model('Store', storeSchema);
