import { logger } from '../../utils/logger.js';

/**
 * Best-effort removal of a stored file. Used for cleanup after a failed DB
 * write or when an image is replaced; failures are logged, not thrown, so they
 * never turn a successful operation into an error response.
 */
export async function removeStoredFileQuietly(storage, publicId) {
  if (!publicId) return;
  try {
    await storage.remove(publicId);
  } catch (error) {
    logger.warn('Failed to remove stored file', { publicId, message: error.message });
  }
}
