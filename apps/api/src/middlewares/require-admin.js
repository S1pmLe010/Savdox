import { AppError } from '../utils/app-error.js';

/**
 * Requires a platform admin. Must run after `authenticate`.
 * Admins are configured server-side (ADMIN_TELEGRAM_IDS); nothing the client
 * sends can grant admin rights.
 *
 * @param {number[]} adminTelegramIds
 */
export function createRequireAdmin(adminTelegramIds) {
  const admins = new Set(adminTelegramIds);
  return function requireAdmin(req, _res, next) {
    if (!req.user) return next(AppError.unauthorized());
    if (!admins.has(req.user.telegramId)) {
      return next(AppError.forbidden('Administrator access required', 'ADMIN_REQUIRED'));
    }
    return next();
  };
}

export function isAdminTelegramId(adminTelegramIds, telegramId) {
  return adminTelegramIds.includes(telegramId);
}
