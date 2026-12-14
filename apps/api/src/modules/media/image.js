import express from 'express';
import { AppError } from '../../utils/app-error.js';

/**
 * Image upload handling.
 *
 * Clients send the image as the raw request body with an image Content-Type
 * (e.g. `fetch(url, { method: 'POST', body: file, headers: { 'Content-Type': file.type } })`).
 * This avoids a multipart parser dependency. The declared Content-Type is NOT
 * trusted: the real type is detected from the file's magic bytes.
 */

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Detects JPEG / PNG / WebP from magic bytes. Returns null for anything else. */
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

/**
 * Middleware chain that reads a raw image body (bounded by maxBytes),
 * verifies its type and exposes it as `req.image = { buffer, mime, ext, size }`.
 * @param {number} maxBytes
 */
export function createImageUpload(maxBytes) {
  const parseRaw = express.raw({ type: ALLOWED_IMAGE_TYPES, limit: maxBytes });

  function requireImage(req, _res, next) {
    if (!req.is(ALLOWED_IMAGE_TYPES)) {
      return next(
        new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Content-Type must be one of: ${ALLOWED_IMAGE_TYPES.join(', ')}`),
      );
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return next(AppError.badRequest('Image body is empty', undefined, 'IMAGE_REQUIRED'));
    }
    const type = detectImageType(req.body);
    if (!type) {
      return next(AppError.badRequest('File is not a valid JPEG, PNG or WebP image', undefined, 'INVALID_IMAGE'));
    }
    req.image = { buffer: req.body, mime: type.mime, ext: type.ext, size: req.body.length };
    return next();
  }

  return [parseRaw, requireImage];
}
