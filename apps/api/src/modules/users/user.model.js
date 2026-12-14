import mongoose from 'mongoose';

/**
 * A SAVDOX user, identified by their Telegram account.
 *
 * There is deliberately no single `role` field: one person can be a customer
 * and a store owner at the same time. Store ownership is derived from
 * `Store.ownerId` (Phase 2) and platform admin rights will be granted
 * explicitly (see docs/architecture.md), never from client input.
 */
const userSchema = new mongoose.Schema(
  {
    telegramId: {
      type: Number,
      required: true,
      immutable: true,
      validate: {
        validator: (value) => Number.isSafeInteger(value) && value > 0,
        message: 'telegramId must be a positive safe integer',
      },
    },
    firstName: { type: String, required: true, trim: true, maxlength: 256 },
    lastName: { type: String, trim: true, maxlength: 256 },
    username: { type: String, trim: true, maxlength: 64 },
    languageCode: { type: String, trim: true, maxlength: 35 },
    photoUrl: { type: String, trim: true, maxlength: 2048 },
    phone: {
      type: String,
      trim: true,
      match: [/^\+?[0-9]{7,15}$/, 'phone must contain 7-15 digits with an optional leading +'],
    },
    isBlocked: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

userSchema.index({ telegramId: 1 }, { unique: true });
userSchema.index({ username: 1 }, { sparse: true });

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
