import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../utils/app-error.js';
import { buildErrorBody } from '../utils/api-response.js';
import { formatZodIssues } from '../utils/zod-issues.js';
import { logger } from '../utils/logger.js';

const HTTP_CLIENT_ERROR_CODES = { 400: 'BAD_REQUEST', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED', 416: 'RANGE_NOT_SATISFIABLE' };
const HTTP_CLIENT_ERROR_MESSAGES = { 403: 'Forbidden', 404: 'Resource not found', 405: 'Method not allowed', 416: 'Range not satisfiable' };

/**
 * Maps any thrown value to an AppError-like shape.
 * Unknown errors become a generic 500 so internals never leak to clients.
 */
export function normalizeError(error) {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    return AppError.badRequest('Request validation failed', formatZodIssues(error.issues), 'VALIDATION_ERROR');
  }

  // body-parser errors (malformed JSON, payload too large, ...)
  if (error?.type === 'entity.parse.failed') {
    return AppError.badRequest('Malformed JSON request body', undefined, 'INVALID_JSON');
  }
  if (error?.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const details = Object.values(error.errors).map((item) => ({ path: item.path, message: item.message }));
    return AppError.badRequest('Data validation failed', details, 'VALIDATION_ERROR');
  }
  if (error instanceof mongoose.Error.CastError) {
    return AppError.badRequest(`Invalid value for "${error.path}"`, undefined, 'INVALID_ID');
  }
  if (error?.code === 11000) {
    const fields = Object.keys(error.keyPattern ?? error.keyValue ?? {});
    return AppError.conflict('A resource with the same unique value already exists', 'DUPLICATE_KEY', { fields });
  }

  // Client errors raised by Express internals (e.g. express.static rejecting a
  // malicious path) carry a 4xx status; keep it instead of reporting a 500.
  const status = error?.status ?? error?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return new AppError(status, HTTP_CLIENT_ERROR_CODES[status] ?? 'BAD_REQUEST', HTTP_CLIENT_ERROR_MESSAGES[status] ?? 'Bad request');
  }

  return new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}

// Express identifies error handlers by their 4-argument signature.
export function errorHandler(error, req, res, _next) {
  const normalized = normalizeError(error);

  if (normalized.statusCode >= 500) {
    logger.error('Unhandled request error', {
      method: req.method,
      path: req.originalUrl,
      message: error?.message,
      stack: error?.stack,
    });
  }

  res.status(normalized.statusCode).json(buildErrorBody(normalized.code, normalized.message, normalized.details));
}
