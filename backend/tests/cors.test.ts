import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app';
import { parseCorsOrigins } from '../src/config/cors';

const ALLOWED_ORIGIN = 'http://localhost:5173';

describe('CORS Configuration and Origin Handling', () => {
  describe('Configured origin validation', () => {
    it('accepts valid single or comma-separated http/https origins without wildcards or paths', () => {
      expect(parseCorsOrigins(undefined)).toEqual([ALLOWED_ORIGIN]);
      expect(parseCorsOrigins('  http://localhost:5173  ')).toEqual([
        ALLOWED_ORIGIN,
      ]);
      expect(
        parseCorsOrigins('http://localhost:5173, https://app.example.com:8443'),
      ).toEqual([ALLOWED_ORIGIN, 'https://app.example.com:8443']);
    });

    it('rejects wildcard, malformed, or path-bearing CORS_ORIGIN values', () => {
      expect(() => parseCorsOrigins('*')).toThrow();
      expect(() => parseCorsOrigins('http://localhost:5173/app')).toThrow();
      expect(() => parseCorsOrigins('http://localhost:5173?foo=bar')).toThrow();
      expect(() => parseCorsOrigins('not-a-url')).toThrow();
      expect(() => parseCorsOrigins('ftp://localhost:5173')).toThrow();
    });
  });

  describe('Allowed-origin requests and preflight handling', () => {
    it('sends exact Access-Control-Allow-Origin without credentialed cookies on GET /api/health', async () => {
      const response = await request(app)
        .get('/api/health')
        .set('Origin', ALLOWED_ORIGIN);

      expect(response.status).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe(
        ALLOWED_ORIGIN,
      );
      expect(
        response.headers['access-control-allow-credentials'],
      ).toBeUndefined();
      expect(response.headers.vary).toMatch(/Origin/i);
    });

    it('handles OPTIONS preflight on public and protected routes without JWT auth blocking', async () => {
      const preflightPaths = [
        '/api/auth/login',
        '/api/auth/register',
        '/api/auth/me',
        '/api/events',
        '/api/bookings/me',
      ];

      for (const path of preflightPaths) {
        const response = await request(app)
          .options(path)
          .set('Origin', ALLOWED_ORIGIN)
          .set('Access-Control-Request-Method', 'POST')
          .set('Access-Control-Request-Headers', 'Authorization, Content-Type');

        expect(response.status).toBe(204);
        expect(response.headers['access-control-allow-origin']).toBe(
          ALLOWED_ORIGIN,
        );
        expect(
          response.headers['access-control-allow-credentials'],
        ).toBeUndefined();

        const allowedMethods = response.headers['access-control-allow-methods']
          ?.split(',')
          .map((method: string) => method.trim().toUpperCase());
        expect(allowedMethods).toEqual(
          expect.arrayContaining(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']),
        );

        const allowedHeaders = response.headers['access-control-allow-headers']
          ?.split(',')
          .map((header: string) => header.trim().toLowerCase());
        expect(allowedHeaders).toEqual(
          expect.arrayContaining(['authorization', 'content-type']),
        );
      }
    });

    it('retains CORS headers on allowed-origin 401 and 404 error responses', async () => {
      const unauthorizedResponse = await request(app)
        .get('/api/auth/me')
        .set('Origin', ALLOWED_ORIGIN);

      expect(unauthorizedResponse.status).toBe(401);
      expect(unauthorizedResponse.headers['access-control-allow-origin']).toBe(
        ALLOWED_ORIGIN,
      );
      expect(
        unauthorizedResponse.headers['access-control-allow-credentials'],
      ).toBeUndefined();

      const notFoundResponse = await request(app)
        .get('/api/nonexistent-route')
        .set('Origin', ALLOWED_ORIGIN);

      expect(notFoundResponse.status).toBe(404);
      expect(notFoundResponse.headers['access-control-allow-origin']).toBe(
        ALLOWED_ORIGIN,
      );
    });
  });

  describe('Disallowed origins and non-browser access', () => {
    it('does not emit permissive CORS headers for unapproved origins including 127.0.0.1 and mismatched ports/schemes', async () => {
      const disallowedOrigins = [
        'http://127.0.0.1:5173',
        'https://localhost:5173',
        'http://localhost:3000',
        'http://localhost:5174',
        'https://evil.example.com',
      ];

      for (const origin of disallowedOrigins) {
        const getResponse = await request(app)
          .get('/api/health')
          .set('Origin', origin);

        expect(
          getResponse.headers['access-control-allow-origin'],
        ).toBeUndefined();
        expect(
          getResponse.headers['access-control-allow-credentials'],
        ).toBeUndefined();

        const preflightResponse = await request(app)
          .options('/api/auth/me')
          .set('Origin', origin)
          .set('Access-Control-Request-Method', 'GET')
          .set('Access-Control-Request-Headers', 'Authorization');

        expect(
          preflightResponse.headers['access-control-allow-origin'],
        ).toBeUndefined();
      }
    });

    it('preserves non-browser API access when no Origin header is sent', async () => {
      const healthResponse = await request(app).get('/api/health');
      expect(healthResponse.status).toBe(200);
      expect(
        healthResponse.headers['access-control-allow-origin'],
      ).toBeUndefined();

      const authResponse = await request(app).get('/api/auth/me');
      expect(authResponse.status).toBe(401);
    });
  });
});
