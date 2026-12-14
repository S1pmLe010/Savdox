import { sendSuccess } from '../../utils/api-response.js';
import { toPublicUser } from './user.service.js';

export function getMe(req, res) {
  return sendSuccess(res, { user: toPublicUser(req.user) });
}
