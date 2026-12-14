import { User } from './user.model.js';
import { AppError } from '../../utils/app-error.js';

/** Maps verified Telegram user fields to our profile fields. */
function profileFromTelegram(telegramUser) {
  return {
    firstName: telegramUser.first_name,
    lastName: telegramUser.last_name,
    username: telegramUser.username,
    languageCode: telegramUser.language_code,
    photoUrl: telegramUser.photo_url,
  };
}

/** Removes undefined values so $set never overwrites with undefined. */
function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

/**
 * Creates or updates a user from VERIFIED Telegram data (login).
 * Profile fields are refreshed on each login; isBlocked/phone are never
 * touched here.
 */
export async function upsertFromTelegramLogin(telegramUser, { now = new Date() } = {}) {
  const profile = compact(profileFromTelegram(telegramUser));
  const unset = Object.fromEntries(
    Object.entries(profileFromTelegram(telegramUser))
      .filter(([, value]) => value === undefined)
      .map(([key]) => [key, '']),
  );
  const update = { $set: { ...profile, lastLoginAt: now }, $setOnInsert: { telegramId: telegramUser.id } };
  if (Object.keys(unset).length > 0) update.$unset = unset;

  return User.findOneAndUpdate({ telegramId: telegramUser.id }, update, {
    upsert: true,
    returnDocument: 'after',
    runValidators: true,
    setDefaultsOnInsert: true,
  });
}

/**
 * Resolves the user for an authenticated request. Creates the account on
 * first sight (the identity is already verified) without rewriting profile
 * data on every request.
 */
export async function findOrCreateFromTelegram(telegramUser) {
  // Read first: the common path must not write on every request.
  const existing = await User.findOne({ telegramId: telegramUser.id });
  if (existing) return existing;
  // Upsert (not create) so concurrent first requests converge on one document.
  return User.findOneAndUpdate(
    { telegramId: telegramUser.id },
    { $setOnInsert: { telegramId: telegramUser.id, ...compact(profileFromTelegram(telegramUser)) } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  );
}

export function assertNotBlocked(user) {
  if (user.isBlocked) throw AppError.forbidden('This account has been blocked', 'USER_BLOCKED');
}

/** Public representation of a user returned by the API. */
export function toPublicUser(user) {
  return {
    id: user._id.toString(),
    telegramId: user.telegramId,
    firstName: user.firstName,
    lastName: user.lastName ?? null,
    username: user.username ?? null,
    languageCode: user.languageCode ?? null,
    photoUrl: user.photoUrl ?? null,
    phone: user.phone ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Admin: block or unblock a user. Admins cannot block themselves or other
 * admins (admin rights are managed via configuration, not the API).
 */
export async function setUserBlocked(userId, isBlocked, { actor, adminTelegramIds }) {
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('User not found', 'USER_NOT_FOUND');
  if (user._id.equals(actor._id)) throw AppError.forbidden('You cannot block yourself', 'CANNOT_BLOCK_SELF');
  if (adminTelegramIds.includes(user.telegramId)) {
    throw AppError.forbidden('Administrators cannot be blocked through the API', 'CANNOT_BLOCK_ADMIN');
  }
  user.isBlocked = isBlocked;
  await user.save();
  return { ...toPublicUser(user), isBlocked: user.isBlocked };
}

/** Updates the caller's own editable profile fields (currently only phone; null clears it). */
export async function updateMyProfile(user, { phone }) {
  if (phone === null) user.set('phone', undefined);
  else if (phone !== undefined) user.phone = phone;
  await user.save();
  return toPublicUser(user);
}
