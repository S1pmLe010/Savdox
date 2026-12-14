import { createHash } from 'node:crypto';

/**
 * Cloudinary storage using signed uploads over the REST API (no SDK).
 * https://cloudinary.com/documentation/authentication_signatures
 */

/**
 * Cloudinary signature: SHA-1 of the alphabetically sorted "key=value" pairs
 * joined with "&", immediately followed by the API secret.
 */
export function signCloudinaryParams(params, apiSecret) {
  const toSign = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(toSign + apiSecret).digest('hex');
}

/**
 * @param {{ cloudName: string, apiKey: string, apiSecret: string, rootFolder?: string,
 *           fetchImpl?: typeof fetch }} options
 */
export function createCloudinaryStorage({ cloudName, apiKey, apiSecret, rootFolder = 'savdox', fetchImpl = fetch }) {
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image`;

  async function call(action, params, file) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signed = { ...params, timestamp };
    const form = new FormData();
    for (const [key, value] of Object.entries(signed)) form.append(key, String(value));
    form.append('api_key', apiKey);
    form.append('signature', signCloudinaryParams(signed, apiSecret));
    if (file) form.append('file', new Blob([file.buffer], { type: file.mime }));

    const response = await fetchImpl(`${endpoint}/${action}`, { method: 'POST', body: form });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Never include credentials; Cloudinary's error message is safe to log.
      throw new Error(`Cloudinary ${action} failed (${response.status}): ${body?.error?.message ?? 'unknown error'}`);
    }
    return body;
  }

  return {
    driver: 'cloudinary',

    async upload(buffer, { folder, mime }) {
      const result = await call('upload', { folder: `${rootFolder}/${folder}` }, { buffer, mime });
      return { url: result.secure_url, publicId: result.public_id };
    },

    async remove(publicId) {
      await call('destroy', { public_id: publicId });
    },
  };
}
