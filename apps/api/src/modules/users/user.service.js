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
