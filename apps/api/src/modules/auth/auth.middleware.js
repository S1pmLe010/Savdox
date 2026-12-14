import { AppError } from '../../utils/app-error.js';

const AUTH_SCHEME = 'tma';

/** Extracts initData from "Authorization: tma <initData>". */
export function extractInitData(header) {
  if (typeof header !== 'string') return null;
  const separator = header.indexOf(' ');
  if (separator === -1) return null;
  const scheme = header.slice(0, separator);
  if (scheme.toLowerCase() !== AUTH_SCHEME) return null;
  const value = header.slice(separator + 1).trim();
  return value || null;
}

/**
 * Builds the authentication middleware. On success sets:
 *   req.user — the User document (from the database, never from the client)
 *   req.auth — { telegramUser, authDate, expiresAt }
 *
 * @param {ReturnType<import('./auth.service.js').createAuthService>} authService
 */
export function createAuthenticate(authService) {
  return async function authenticate(req, _res, next) {
    const initData = extractInitData(req.get('authorization'));
    if (!initData) {
      throw AppError.unauthorized('Missing or malformed Authorization header. Expected: "tma <initData>"');
    }
    const { user, verified } = await authService.authenticateInitData(initData);
    req.user = user;
    req.auth = { telegramUser: verified.user, authDate: verified.authDate, expiresAt: verified.expiresAt };
    next();
  };
}
