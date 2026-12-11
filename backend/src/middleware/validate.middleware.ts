import type { RequestHandler } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { AppError, type ValidationErrorDetail } from '../utils/app-error';

export function formatZodErrorDetails(
  error: ZodError,
): ValidationErrorDetail[] {
  return error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys' && issue.keys.length > 0) {
      return {
        field: issue.keys.join(', '),
        message: `Unsupported field(s): ${issue.keys.join(', ')}.`,
      };
    }

    return {
      field: issue.path.length > 0 ? issue.path.join('.') : 'body',
      message: issue.message,
    };
  });
}

/**
 * Validates `req.body` against a Zod schema and replaces it with parsed output.
 */
export function validateBody<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Request validation failed.',
          formatZodErrorDetails(parsed.error),
        ),
      );
      return;
    }

    req.body = parsed.data;
    next();
  };
}

/**
 * Validates `req.query` against a Zod schema and replaces it with parsed output.
 */
export function validateQuery<T extends ZodTypeAny>(schema: T): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Query validation failed.',
          formatZodErrorDetails(parsed.error),
        ),
      );
      return;
    }

    req.query = parsed.data as typeof req.query;
    next();
  };
}

/**
 * Validates `req.params` against a Zod schema and replaces it with parsed output.
 */
export function validateParams<T extends ZodTypeAny>(
  schema: T,
): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Route parameter validation failed.',
          formatZodErrorDetails(parsed.error),
        ),
      );
      return;
    }

    req.params = parsed.data as typeof req.params;
    next();
  };
}
