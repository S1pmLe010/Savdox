import { createLocalStorage } from './local.storage.js';
import { createCloudinaryStorage } from './cloudinary.storage.js';

/**
 * Storage interface used by services:
 *   upload(buffer, { folder, ext, mime }) -> Promise<{ url, publicId }>
 *   remove(publicId) -> Promise<void>
 */
export function createStorage(config) {
  if (config.STORAGE_DRIVER === 'cloudinary') {
    return createCloudinaryStorage({
      cloudName: config.CLOUDINARY_CLOUD_NAME,
      apiKey: config.CLOUDINARY_API_KEY,
      apiSecret: config.CLOUDINARY_API_SECRET,
    });
  }
  return createLocalStorage({ rootDir: config.LOCAL_UPLOAD_DIR, publicBaseUrl: config.PUBLIC_BASE_URL });
}
