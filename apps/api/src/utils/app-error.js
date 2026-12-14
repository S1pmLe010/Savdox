/**
 * Operational error with an HTTP status and a stable machine-readable code.
 * Throw these from services; the central error handler turns them into
 * consistent JSON responses.
 */
export class AppError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} code      e.g. "VALIDATION_ERROR", "CART_STORE_CONFLICT"
   * @param {string} message   Safe to show to API clients.
   * @param {unknown} [details]
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }

  static badRequest(message = 'Bad request', details, code = 'BAD_REQUEST') {
    return new AppError(400, code, message, details);
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
    return new AppError(401, code, message);
  }

  static forbidden(message = 'You do not have permission to perform this action', code = 'FORBIDDEN') {
    return new AppError(403, code, message);
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new AppError(404, code, message);
  }

  static conflict(message = 'Conflict', code = 'CONFLICT', details) {
    return new AppError(409, code, message, details);
  }
}
