import { AppError } from '../utils/app-error.js';
import { formatZodIssues } from '../utils/zod-issues.js';

const LOCATIONS = ['params', 'query', 'body'];

/**
 * Request validation middleware.
 *
 * Usage: router.post('/x', validate({ body: schema, query: schema }), controller)
 *
 * Parsed (and coerced/stripped) values are stored on `req.validated`.
 * `req.body` is also replaced with the parsed body. Express 5 exposes
 * `req.query` as a read-only getter, so controllers must read
 * `req.validated.query` rather than `req.query`.
 *
 * @param {Partial<Record<'params'|'query'|'body', import('zod').ZodType>>} schemas
 */
export function validate(schemas) {
  return function validateRequest(req, _res, next) {
    const validated = {};
    const problems = [];

    for (const location of LOCATIONS) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? {});
      if (result.success) validated[location] = result.data;
      else problems.push(...formatZodIssues(result.error.issues, location));
    }

    if (problems.length > 0) {
      return next(AppError.badRequest('Request validation failed', problems, 'VALIDATION_ERROR'));
    }

    req.validated = { ...req.validated, ...validated };
    if (validated.body !== undefined) req.body = validated.body;
    return next();
  };
}
