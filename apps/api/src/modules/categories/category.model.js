import mongoose from 'mongoose';

/**
 * Product/store category. Two levels in the MVP: root categories
 * (parentId = null) and their subcategories.
 */
const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    icon: { type: String, trim: true, maxlength: 200 },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0, min: -10_000, max: 10_000 },
  },
  { timestamps: true, versionKey: false },
);

categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ parentId: 1, isActive: 1, sortOrder: 1 });

export const Category = mongoose.models.Category ?? mongoose.model('Category', categorySchema);
