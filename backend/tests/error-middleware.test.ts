import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import app from '../src/app';
import {
  errorHandler,
  notFoundHandler,
} from '../src/middleware/error.middleware';

describe('Error and Not-Found Middleware', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('returns 404 NOT_FOUND for unmatched routes without exposing internal path or server details', async () => {
    const response = await request(app).get('/api/does-not-exist/secret-path');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found.',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('secret-path');
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });

  it('handles direct ZodError instances with 400 VALIDATION_ERROR without echoing sensitive field values', async () => {
    const testApp = express();
    const schema = z.object({
      password: z.string().min(8, 'Password too short.'),
    });

    testApp.post('/zod-direct', express.json(), (req, _res, next) => {
      try {
        schema.parse(req.body);
      } catch (error) {
        next(error);
      }
    });
    testApp.use(notFoundHandler);
    testApp.use(errorHandler);

    const sensitiveInput = 'sec123';
    const response = await request(testApp)
      .post('/zod-direct')
      .send({ password: sensitiveInput });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: [
          {
            field: 'password',
            message: 'Password too short.',
          },
        ],
      },
    });
    expect(JSON.stringify(response.body)).not.toContain(sensitiveInput);
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });

  it('strips stack traces, SQL queries, environment secrets, and raw messages from 500 responses', async () => {
    const testApp = express();
    const fakeSecret = 'super-sensitive-jwt-or-db-secret-value';
    const fakeSql =
      'SELECT password_hash FROM users WHERE email = admin@example.com';

    testApp.get('/boom-error', () => {
      throw new Error(`Query failed: ${fakeSql} with ${fakeSecret}`);
    });
    testApp.get('/boom-non-error', () => {
      throw { rawInternal: fakeSecret };
    });
    testApp.use(errorHandler);

    const errRes = await request(testApp).get('/boom-error');
    expect(errRes.status).toBe(500);
    expect(errRes.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    const serialized = JSON.stringify(errRes.body);
    expect(serialized).not.toContain(fakeSecret);
    expect(serialized).not.toContain(fakeSql);
    expect(serialized).not.toContain('stack');

    const nonErrRes = await request(testApp).get('/boom-non-error');
    expect(nonErrRes.status).toBe(500);
    expect(nonErrRes.body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(JSON.stringify(nonErrRes.body)).not.toContain(fakeSecret);
  });

  it('logs only the safe error name outside test mode without leaking error messages or secrets', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const testApp = express();
    const secret = 'do-not-log-this-secret-value';
    testApp.get('/prod-error', () => {
      throw new TypeError(`Sensitive failure detail: ${secret}`);
    });
    testApp.get('/prod-unknown', () => {
      throw 'raw string containing secret';
    });
    testApp.use(errorHandler);

    const res1 = await request(testApp).get('/prod-error');
    expect(res1.status).toBe(500);
    expect(consoleSpy).toHaveBeenCalledWith(
      'Unhandled server error (TypeError)',
    );
    expect(consoleSpy.mock.calls.flat().join(' ')).not.toContain(secret);

    const res2 = await request(testApp).get('/prod-unknown');
    expect(res2.status).toBe(500);
    expect(consoleSpy).toHaveBeenCalledWith(
      'Unhandled server error (UnknownError)',
    );
    expect(consoleSpy.mock.calls.flat().join(' ')).not.toContain('raw string');
  });
});
