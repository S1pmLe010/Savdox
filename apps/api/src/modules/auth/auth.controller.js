import { sendSuccess } from '../../utils/api-response.js';
import { toPublicUser } from '../users/user.service.js';

/** @param {ReturnType<import('./auth.service.js').createAuthService>} authService */
export function createAuthController(authService) {
  async function telegramLogin(req, res) {
    const { user, authDate, expiresAt } = await authService.loginWithTelegram(req.body.initData);
    return sendSuccess(res, {
      user: toPublicUser(user),
      auth: {
        scheme: 'tma',
        authDate: authDate.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    });
  }

  return { telegramLogin };
}
