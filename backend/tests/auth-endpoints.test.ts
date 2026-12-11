import { Role } from '@prisma/client';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../src/app';
import { verifyTestDatabaseSafety } from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';
import { verifyAccessToken } from '../src/utils/jwt';
import { cleanTestDatabase } from './helpers/test-db';

describe('Authentication Endpoints (Register and Login)', () => {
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

  describe('POST /api/auth/register', () => {
    it('registers a regular user, hashes password with 10 rounds, and returns safe user + JWT', async () => {
      const response = await request(app).post('/api/auth/register').send({
        name: '  Alice Example  ',
        email: '  Alice.Example@Example.COM  ',
        password: 'Password@123',
      });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        success: true,
        message: expect.any(String),
        data: {
          user: {
            id: expect.any(String),
            name: 'Alice Example',
            email: 'alice.example@example.com',
            role: Role.USER,
          },
          token: expect.any(String),
        },
      });
      expect(response.body.data.user.passwordHash).toBeUndefined();

      const tokenPayload = verifyAccessToken(response.body.data.token);
      expect(tokenPayload.sub).toBe(response.body.data.user.id);

      const dbUser = await prisma.user.findUnique({
        where: { id: response.body.data.user.id },
      });
      expect(dbUser).not.toBeNull();
      expect(dbUser?.email).toBe('alice.example@example.com');
      expect(dbUser?.name).toBe('Alice Example');
      expect(dbUser?.role).toBe(Role.USER);
      expect(bcrypt.getRounds(dbUser!.passwordHash)).toBe(10);
      await expect(
        bcrypt.compare('Password@123', dbUser!.passwordHash),
      ).resolves.toBe(true);
    });

    it('preserves leading and trailing spaces in passwords without trimming', async () => {
      const spacedPassword = '  PassWord12  ';
      const registerResponse = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Spaced Password User',
          email: 'spaced@example.com',
          password: spacedPassword,
        });

      expect(registerResponse.status).toBe(201);

      const exactLogin = await request(app).post('/api/auth/login').send({
        email: 'spaced@example.com',
        password: spacedPassword,
      });
      expect(exactLogin.status).toBe(200);

      const trimmedLogin = await request(app).post('/api/auth/login').send({
        email: 'spaced@example.com',
        password: spacedPassword.trim(),
      });
      expect(trimmedLogin.status).toBe(401);
    });

    it('rejects unsupported fields such as role escalation attempts with 400 VALIDATION_ERROR', async () => {
      const response = await request(app).post('/api/auth/register').send({
        name: 'Sneaky User',
        email: 'sneaky@example.com',
        password: 'Password@123',
        role: Role.ADMIN,
      });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
          details: expect.any(Array),
        },
      });

      const created = await prisma.user.findUnique({
        where: { email: 'sneaky@example.com' },
      });
      expect(created).toBeNull();
    });

    it('validates name length after trimming, email format, and password length/UTF-8 byte limits', async () => {
      const shortNameRes = await request(app).post('/api/auth/register').send({
        name: '  A  ',
        email: 'valid@example.com',
        password: 'Password@123',
      });
      expect(shortNameRes.status).toBe(400);
      expect(shortNameRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(shortNameRes.body.error.details.length).toBeGreaterThan(0);

      const longNameRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'a'.repeat(101),
          email: 'valid@example.com',
          password: 'Password@123',
        });
      expect(longNameRes.status).toBe(400);
      expect(longNameRes.body.error.code).toBe('VALIDATION_ERROR');

      const badEmailRes = await request(app).post('/api/auth/register').send({
        name: 'Valid Name',
        email: 'not-an-email',
        password: 'Password@123',
      });
      expect(badEmailRes.status).toBe(400);
      expect(badEmailRes.body.error.code).toBe('VALIDATION_ERROR');

      const shortPasswordRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Valid Name',
          email: 'valid@example.com',
          password: '1234567',
        });
      expect(shortPasswordRes.status).toBe(400);
      expect(shortPasswordRes.body.error.code).toBe('VALIDATION_ERROR');

      const over72AsciiRes = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Valid Name',
          email: 'valid@example.com',
          password: 'a'.repeat(73),
        });
      expect(over72AsciiRes.status).toBe(400);
      expect(over72AsciiRes.body.error.code).toBe('VALIDATION_ERROR');

      // 19 4-byte UTF-8 emojis = 76 bytes (> 72 UTF-8 bytes even though string.length === 38)
      const over72Utf8Res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Valid Name',
          email: 'valid@example.com',
          password: '🔒'.repeat(19),
        });
      expect(over72Utf8Res.status).toBe(400);
      expect(over72Utf8Res.body.error.code).toBe('VALIDATION_ERROR');

      // Exactly 72 UTF-8 bytes is accepted
      const exact72Res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Valid Name',
          email: 'exact72@example.com',
          password: 'a'.repeat(72),
        });
      expect(exact72Res.status).toBe(201);
    });

    it('returns 409 EMAIL_ALREADY_EXISTS for duplicate emails including case/whitespace variants', async () => {
      const first = await request(app).post('/api/auth/register').send({
        name: 'First User',
        email: 'duplicate@example.com',
        password: 'Password@123',
      });
      expect(first.status).toBe(201);

      const second = await request(app).post('/api/auth/register').send({
        name: 'Second User',
        email: '  DUPLICATE@Example.COM  ',
        password: 'Password@456',
      });
      expect(second.status).toBe(409);
      expect(second.body).toEqual({
        success: false,
        error: {
          code: 'EMAIL_ALREADY_EXISTS',
          message: expect.any(String),
        },
      });
    });

    it('handles concurrent duplicate registrations safely with 409 EMAIL_ALREADY_EXISTS', async () => {
      const payload = {
        name: 'Concurrent User',
        email: 'concurrent@example.com',
        password: 'Password@123',
      };

      const [resA, resB] = await Promise.all([
        request(app).post('/api/auth/register').send(payload),
        request(app).post('/api/auth/register').send(payload),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const conflictRes = resA.status === 409 ? resA : resB;
      expect(conflictRes.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
    });

    it('returns 400 for malformed JSON payloads', async () => {
      const response = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send('{ invalid json');

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/login', () => {
    it('authenticates a regular USER and returns safe user + HS256 JWT', async () => {
      const passwordHash = await bcrypt.hash('User@12345', 10);
      const user = await prisma.user.create({
        data: {
          name: 'Regular User',
          email: 'user@example.com',
          passwordHash,
          role: Role.USER,
        },
      });

      const response = await request(app).post('/api/auth/login').send({
        email: '  USER@Example.COM  ',
        password: 'User@12345',
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: expect.any(String),
        data: {
          user: {
            id: user.id,
            name: 'Regular User',
            email: 'user@example.com',
            role: Role.USER,
          },
          token: expect.any(String),
        },
      });
      expect(response.body.data.user.passwordHash).toBeUndefined();
      expect(verifyAccessToken(response.body.data.token).sub).toBe(user.id);
    });

    it('authenticates an ADMIN account through the same login endpoint', async () => {
      const passwordHash = await bcrypt.hash('Admin@12345', 10);
      const admin = await prisma.user.create({
        data: {
          name: 'Admin User',
          email: 'admin@example.com',
          passwordHash,
          role: Role.ADMIN,
        },
      });

      const response = await request(app).post('/api/auth/login').send({
        email: 'admin@example.com',
        password: 'Admin@12345',
      });

      expect(response.status).toBe(200);
      expect(response.body.data.user).toEqual({
        id: admin.id,
        name: 'Admin User',
        email: 'admin@example.com',
        role: Role.ADMIN,
      });
      expect(response.body.data.user.passwordHash).toBeUndefined();
      expect(verifyAccessToken(response.body.data.token).sub).toBe(admin.id);
    });

    it('returns identical 401 INVALID_CREDENTIALS response for wrong password and nonexistent email', async () => {
      const passwordHash = await bcrypt.hash('User@12345', 10);
      await prisma.user.create({
        data: {
          name: 'Existing User',
          email: 'existing@example.com',
          passwordHash,
          role: Role.USER,
        },
      });

      const wrongPasswordRes = await request(app).post('/api/auth/login').send({
        email: 'existing@example.com',
        password: 'WrongPassword!',
      });

      const missingUserRes = await request(app).post('/api/auth/login').send({
        email: 'nonexistent@example.com',
        password: 'User@12345',
      });

      expect(wrongPasswordRes.status).toBe(401);
      expect(missingUserRes.status).toBe(401);

      const expectedError = {
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        },
      };
      expect(wrongPasswordRes.body).toEqual(expectedError);
      expect(missingUserRes.body).toEqual(expectedError);
    });

    it('returns 400 VALIDATION_ERROR for malformed login requests', async () => {
      const missingPassword = await request(app).post('/api/auth/login').send({
        email: 'user@example.com',
      });
      expect(missingPassword.status).toBe(400);
      expect(missingPassword.body.error.code).toBe('VALIDATION_ERROR');

      const badEmail = await request(app).post('/api/auth/login').send({
        email: 'invalid-email',
        password: 'Password@123',
      });
      expect(badEmail.status).toBe(400);
      expect(badEmail.body.error.code).toBe('VALIDATION_ERROR');

      const extraField = await request(app).post('/api/auth/login').send({
        email: 'user@example.com',
        password: 'Password@123',
        role: Role.ADMIN,
      });
      expect(extraField.status).toBe(400);
      expect(extraField.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects login passwords exceeding bcrypt 72 UTF-8 byte limit with 400 VALIDATION_ERROR', async () => {
      const tooLongAsciiRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'user@example.com',
          password: 'a'.repeat(73),
        });

      expect(tooLongAsciiRes.status).toBe(400);
      expect(tooLongAsciiRes.body.error.code).toBe('VALIDATION_ERROR');

      const tooLongUtf8Res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'user@example.com',
          password: 'é'.repeat(37), // 74 UTF-8 bytes
        });

      expect(tooLongUtf8Res.status).toBe(400);
      expect(tooLongUtf8Res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
