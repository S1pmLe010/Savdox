import { sendSuccess } from '../../utils/api-response.js';
import { setUserBlocked, toPublicUser, updateMyProfile } from './user.service.js';
import { isAdminTelegramId } from '../../middlewares/require-admin.js';

/** @param {{ adminTelegramIds: number[] }} deps */
export function createUserController({ adminTelegramIds }) {
  return {
    getMe(req, res) {
      // `permissions` is informational for the UI; every check is enforced server-side.
      return sendSuccess(res, {
        user: toPublicUser(req.user),
        permissions: { isAdmin: isAdminTelegramId(adminTelegramIds, req.user.telegramId) },
      });
    },
    async updateMe(req, res) {
      return sendSuccess(res, { user: await updateMyProfile(req.user, req.body) });
    },
    async adminSetBlocked(req, res) {
      const user = await setUserBlocked(req.validated.params.userId, req.body.isBlocked, {
        actor: req.user,
        adminTelegramIds,
      });
      return sendSuccess(res, { user });
    },
  };
}
