import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Local filesystem storage for development. Files are served by the API at
 * /uploads/... (see app.js). Not intended for production: files live on one
 * machine's disk.
 *
 * @param {{ rootDir: string, publicBaseUrl: string }} options
 */
export function createLocalStorage({ rootDir, publicBaseUrl }) {
  const root = path.resolve(rootDir);
  const base = publicBaseUrl.replace(/\/+$/, '');

  function resolveSafe(publicId) {
    const target = path.resolve(root, publicId);
    if (!target.startsWith(root + path.sep)) throw new Error('Invalid storage path');
    return target;
  }

  return {
    driver: 'local',
    rootDir: root,

    /** @param {Buffer} buffer @param {{ folder: string, ext: string }} options */
    async upload(buffer, { folder, ext }) {
      const safeFolder = folder
        .replace(/[^a-z0-9/_-]/gi, '')
        .split('/')
        .filter(Boolean)
        .join('/');
      const publicId = `${safeFolder}/${randomUUID()}.${ext}`;
      const target = resolveSafe(publicId);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, buffer, { flag: 'wx' });
      return { url: `${base}/uploads/${publicId}`, publicId };
    },

    async remove(publicId) {
      await rm(resolveSafe(publicId), { force: true });
    },
  };
}
