import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app';
import { getJwtConfig } from '../src/config/env';
import { verifyTestDatabaseSafety } from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';
import {
  authenticate,
  createAuthenticateMiddleware,
  requireAdmin,
} from '../src/middleware/auth.middleware';
import { errorHandler } from '../src/middleware/error.middleware';
import { signAccessToken } from '../src/utils/jwt';
import { cleanTestDatabase } from './helpers/test-db';

describe('Auth Middleware and GET /api/auth/me', () => {
  beforeAll(async () => {
    await verifyTestDatabaseSafety(prisma);
  });

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await prisma.$disconnect();
  });

  describe('GET /api/auth/me', () => {
    it('returns 200 with the authenticated user safe profile and never returns passwordHash', async () => {
      const registerRes = await request(app).post('/api/auth/register').send({
        name: 'Session User',
        email: 'session@example.com',
        password: 'Password@123',
      });
      const token = registerRes.body.data.token as string;
      const userId = registerRes.body.data.user.id as string;

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body).toEqual({
        success: true,
        message: expect.any(String),
        data: {
          user: {
            id: userId,
            name: 'Session User',
            email: 'session@example.com',
            role: Role.USER,
          },
        },
      });
      expect(meRes.body.data.user.passwordHash).toBeUndefined();
    });

    it('uses PostgreSQL as the source of truth for the user role', async () => {
      const passwordHash = await bcrypt.hash('Password@123', 10);
      const user = await prisma.user.create({
        data: {
          name: 'Promoted User',
          email: 'promoted@example.com',
          passwordHash,
          role: Role.USER,
        },
      });
      const token = signAccessToken(user.id);

      await prisma.user.update({
        where: { id: user.id },
        data: { role: Role.ADMIN },
      });

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.role).toBe(Role.ADMIN);
    });

    it('returns 401 when Authorization header is missing or malformed', async () => {
      const missingRes = await request(app).get('/api/auth/me');
      expect(missingRes.status).toBe(401);
      expect(missingRes.body.success).toBe(false);

      const malformedHeaders = [
        'Basic dXNlcjpwYXNz',
        'Bearer',
        'Bearer   ',
        'Bearer token-one extra-part',
        'raw-token-without-scheme',
      ];

      for (const header of malformedHeaders) {
        const res = await request(app)
          .get('/api/auth/me')
          .set('Authorization', header);
        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
      }
    });

    it('returns 401 for invalid, expired, non-HS256, missing-exp, or bad-sub tokens', async () => {
      const { secret } = getJwtConfig();
      const userId = '550e8400-e29b-41d4-a716-446655440000';

      const badTokens = [
        'not.a.jwt',
        jwt.sign({ sub: userId }, 'wrong-secret-at-least-32-bytes-long!', {
          algorithm: 'HS256',
          expiresIn: '1h',
        }),
        jwt.sign({ sub: userId }, secret, {
          algorithm: 'HS256',
          expiresIn: -5,
        }),
        jwt.sign({ sub: userId }, secret, {
          algorithm: 'HS512',
          expiresIn: '1h',
        }),
        jwt.sign({ sub: userId }, secret, {
          algorithm: 'HS256',
        }),
        jwt.sign({ sub: 'not-a-uuid' }, secret, {
          algorithm: 'HS256',
          expiresIn: '1h',
        }),
      ];

      for (const token of badTokens) {
        const res = await request(app)
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
      }
    });

    it('returns 401 when the user encoded in the token no longer exists in PostgreSQL', async () => {
      const passwordHash = await bcrypt.hash('Password@123', 10);
      const user = await prisma.user.create({
        data: {
          name: 'Deleted User',
          email: 'deleted@example.com',
          passwordHash,
          role: Role.USER,
        },
      });
      const token = signAccessToken(user.id);

      await prisma.user.delete({ where: { id: user.id } });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('treats unexpected database errors during authentication as 500 server errors rather than 401', async () => {
      const token = signAccessToken('550e8400-e29b-41d4-a716-446655440000');
      const failingAuthenticate = createAuthenticateMiddleware(async () => {
        throw new Error('Connection terminated unexpectedly');
      });

      const testApp = express();
      testApp.get('/protected', failingAuthenticate, (_req, res) => {
        res.status(200).json({ ok: true });
      });
      testApp.use(errorHandler);

      const res = await request(testApp)
        .get('/protected')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        success: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred.',
        },
      });
    });
  });

  describe('requireAdmin middleware', () => {
    function buildProtectedAdminTestApp() {
      const testApp = express();
      testApp.use(express.json());
      testApp.get('/admin-only-no-auth', requireAdmin, (_req, res) => {
        res.status(200).json({ ok: true });
      });
      testApp.post('/admin-only', authenticate, requireAdmin, (req, res) => {
        res.status(200).json({ success: true, user: req.user });
      });
      testApp.use(errorHandler);
      return testApp;
    }

    it('returns 401 when no authenticated user is present on req', async () => {
      const testApp = buildProtectedAdminTestApp();
      const res = await request(testApp).get('/admin-only-no-auth');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 FORBIDDEN for regular USER even if request payload or query supplies role ADMIN', async () => {
      const testApp = buildProtectedAdminTestApp();
      const passwordHash = await bcrypt.hash('User@12345', 10);
      const regularUser = await prisma.user.create({
        data: {
          name: 'Normal User',
          email: 'normal@example.com',
          passwordHash,
          role: Role.USER,
        },
      });
      const token = signAccessToken(regularUser.id);

      const res = await request(testApp)
        .post('/admin-only?role=ADMIN')
        .set('Authorization', `Bearer ${token}`)
        .send({ role: Role.ADMIN });

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: expect.any(String),
        },
      });
    });

    it('allows ADMIN users authenticated from PostgreSQL to proceed', async () => {
      const testApp = buildProtectedAdminTestApp();
      const passwordHash = await bcrypt.hash('Admin@12345', 10);
      const adminUser = await prisma.user.create({
        data: {
          name: 'Admin User',
          email: 'admin@example.com',
          passwordHash,
          role: Role.ADMIN,
        },
      });
      const token = signAccessToken(adminUser.id);

      const res = await request(testApp)
        .post('/admin-only')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.user.role).toBe(Role.ADMIN);
    });
  });
});
