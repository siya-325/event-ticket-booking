import type { RequestHandler } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { AppError, type ValidationErrorDetail } from '../utils/app-error';

type RequestPart = 'body' | 'query' | 'params';

export function formatZodErrorDetails(
  error: ZodError,
  fallbackField: RequestPart = 'body',
): ValidationErrorDetail[] {
  return error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys' && issue.keys.length > 0) {
      return {
        field: issue.keys.join(', '),
        message: `Unsupported field(s): ${issue.keys.join(', ')}.`,
      };
    }

    return {
      field: issue.path.length > 0 ? issue.path.join('.') : fallbackField,
      message: issue.message,
    };
  });
}

function createRequestValidator<T extends ZodTypeAny>(
  part: RequestPart,
  errorMessage: string,
  schema: T,
): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[part]);
    if (!parsed.success) {
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          errorMessage,
          formatZodErrorDetails(parsed.error, part),
        ),
      );
      return;
    }

    req[part] = parsed.data as (typeof req)[typeof part];
    next();
  };
}

/**
 * Validates `req.body` against a Zod schema and replaces it with parsed output.
 */
export function validateBody<T extends ZodTypeAny>(schema: T): RequestHandler {
  return createRequestValidator('body', 'Request validation failed.', schema);
}

/**
 * Validates `req.query` against a Zod schema and replaces it with parsed output.
 */
export function validateQuery<T extends ZodTypeAny>(schema: T): RequestHandler {
  return createRequestValidator('query', 'Query validation failed.', schema);
}

/**
 * Validates `req.params` against a Zod schema and replaces it with parsed output.
 */
export function validateParams<T extends ZodTypeAny>(
  schema: T,
): RequestHandler {
  return createRequestValidator(
    'params',
    'Route parameter validation failed.',
    schema,
  );
}
