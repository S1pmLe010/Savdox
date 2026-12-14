import { verifyTelegramInitData } from './telegram-init-data.js';
import { assertNotBlocked, findOrCreateFromTelegram, upsertFromTelegramLogin } from '../users/user.service.js';

/**
 * @param {{ botToken: string, maxAgeSeconds: number }} telegramConfig
 */
export function createAuthService(telegramConfig) {
  function verify(initData) {
    return verifyTelegramInitData(initData, telegramConfig);
  }

  /** Explicit login: verifies initData, creates/refreshes the user. */
  async function loginWithTelegram(initData) {
    const verified = verify(initData);
    const user = await upsertFromTelegramLogin(verified.user);
    assertNotBlocked(user);
    return { user, authDate: verified.authDate, expiresAt: verified.expiresAt };
  }

  /** Per-request authentication used by the `authenticate` middleware. */
  async function authenticateInitData(initData) {
    const verified = verify(initData);
    const user = await findOrCreateFromTelegram(verified.user);
    assertNotBlocked(user);
    return { user, verified };
  }

  return { loginWithTelegram, authenticateInitData };
}
