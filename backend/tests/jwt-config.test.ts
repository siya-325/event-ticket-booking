import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { getJwtConfig, validateJwtConfig } from '../src/config/env';
import { signAccessToken, verifyAccessToken } from '../src/utils/jwt';

const VALID_HEX_SECRET =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const VALID_USER_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('JWT Configuration and Token Utilities', () => {
  describe('validateJwtConfig', () => {
    it('rejects missing JWT_SECRET', () => {
      expect(() => validateJwtConfig({})).toThrow(/JWT_SECRET/i);
    });

    it('rejects empty or whitespace-only JWT_SECRET', () => {
      expect(() => validateJwtConfig({ JWT_SECRET: '' })).toThrow(
        /JWT_SECRET/i,
      );
      expect(() => validateJwtConfig({ JWT_SECRET: '   \t\n  ' })).toThrow(
        /JWT_SECRET/i,
      );
    });

    it('rejects JWT_SECRET shorter than 32 UTF-8 bytes without exposing the secret', () => {
      const shortSecret = 'short-secret-value-under-32-byt'; // 31 ASCII bytes
      let thrownMessage = '';
      try {
        validateJwtConfig({ JWT_SECRET: shortSecret });
      } catch (error) {
        thrownMessage = error instanceof Error ? error.message : String(error);
      }

      expect(thrownMessage).toMatch(/32/);
      expect(thrownMessage).not.toContain(shortSecret);
    });

    it('validates UTF-8 byte length rather than JavaScript string length', () => {
      // 16 characters of U+00E9 ("é") = 32 UTF-8 bytes (passes byte check)
      const multiByte32Bytes = 'é'.repeat(16);
      // 15 characters of U+00E9 ("é") = 30 UTF-8 bytes (fails byte check)
      const multiByte30Bytes = 'é'.repeat(15);

      expect(() => validateJwtConfig({ JWT_SECRET: multiByte30Bytes })).toThrow(
        /32/,
      );
      expect(validateJwtConfig({ JWT_SECRET: multiByte32Bytes }).secret).toBe(
        multiByte32Bytes,
      );
    });

    it('rejects obviously insecure placeholder secrets without leaking them', () => {
      const placeholders = [
        'REPLACE_WITH_SECURE_RANDOM_JWT_SECRET',
        'REPLACE_WITH_TEST_ONLY_JWT_SECRET',
        'changeme-changeme-changeme-changeme',
        'your-jwt-secret-placeholder-value',
        'test-secret-do-not-use-in-production',
        'dev-secret-value-for-local-testing-123',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      ];

      for (const placeholder of placeholders) {
        let thrownMessage = '';
        try {
          validateJwtConfig({ JWT_SECRET: placeholder });
        } catch (error) {
          thrownMessage =
            error instanceof Error ? error.message : String(error);
        }

        expect(thrownMessage).not.toBe('');
        expect(thrownMessage).not.toContain(placeholder);
      }
    });

    it('accepts a valid 64-byte hex secret and defaults JWT_EXPIRES_IN to 24h', () => {
      const config = validateJwtConfig({
        JWT_SECRET: VALID_HEX_SECRET,
      });

      expect(config).toEqual({
        secret: VALID_HEX_SECRET,
        expiresIn: '24h',
      });
    });

    it('uses configured JWT_EXPIRES_IN when valid and rejects invalid values', () => {
      const custom = validateJwtConfig({
        JWT_SECRET: VALID_HEX_SECRET,
        JWT_EXPIRES_IN: '1h',
      });
      expect(custom.expiresIn).toBe('1h');

      expect(() =>
        validateJwtConfig({
          JWT_SECRET: VALID_HEX_SECRET,
          JWT_EXPIRES_IN: 'not-a-duration',
        }),
      ).toThrow(/JWT_EXPIRES_IN/i);
    });

    it('validates the active test environment configuration via getJwtConfig', () => {
      const config = getJwtConfig();
      expect(Buffer.byteLength(config.secret, 'utf8')).toBeGreaterThanOrEqual(
        32,
      );
      expect(config.expiresIn).toBeTruthy();
    });
  });

  describe('signAccessToken and verifyAccessToken', () => {
    it('signs and verifies an HS256 access token containing sub and exp without extra PII', () => {
      const token = signAccessToken(VALID_USER_ID);
      const decodedHeader = JSON.parse(
        Buffer.from(token.split('.')[0], 'base64url').toString('utf8'),
      ) as { alg?: string };

      expect(decodedHeader.alg).toBe('HS256');

      const rawPayload = jwt.decode(token) as Record<string, unknown>;
      expect(rawPayload.sub).toBe(VALID_USER_ID);
      expect(typeof rawPayload.exp).toBe('number');
      expect(rawPayload.role).toBeUndefined();
      expect(rawPayload.email).toBeUndefined();
      expect(rawPayload.passwordHash).toBeUndefined();

      const verified = verifyAccessToken(token);
      expect(verified.sub).toBe(VALID_USER_ID);
      expect(typeof verified.exp).toBe('number');
    });

    it('rejects tokens signed with a different secret', () => {
      const token = jwt.sign(
        { sub: VALID_USER_ID },
        'different-secret-key-that-is-32-bytes!',
        {
          algorithm: 'HS256',
          expiresIn: '1h',
        },
      );

      expect(() => verifyAccessToken(token)).toThrow();
    });

    it('rejects tokens signed with algorithms other than HS256', () => {
      const { secret } = getJwtConfig();
      const hs512Token = jwt.sign({ sub: VALID_USER_ID }, secret, {
        algorithm: 'HS512',
        expiresIn: '1h',
      });

      expect(() => verifyAccessToken(hs512Token)).toThrow();
    });

    it('rejects expired tokens', () => {
      const { secret } = getJwtConfig();
      const expiredToken = jwt.sign({ sub: VALID_USER_ID }, secret, {
        algorithm: 'HS256',
        expiresIn: -10,
      });

      expect(() => verifyAccessToken(expiredToken)).toThrow();
    });

    it('rejects tokens missing an exp claim', () => {
      const { secret } = getJwtConfig();
      const noExpToken = jwt.sign({ sub: VALID_USER_ID }, secret, {
        algorithm: 'HS256',
      });

      expect(() => verifyAccessToken(noExpToken)).toThrow(/exp/i);
    });

    it('rejects tokens with a missing or non-UUID sub claim', () => {
      const { secret } = getJwtConfig();
      const badSubToken = jwt.sign({ sub: 'not-a-uuid' }, secret, {
        algorithm: 'HS256',
        expiresIn: '1h',
      });
      const missingSubToken = jwt.sign({}, secret, {
        algorithm: 'HS256',
        expiresIn: '1h',
      });

      expect(() => verifyAccessToken(badSubToken)).toThrow();
      expect(() => verifyAccessToken(missingSubToken)).toThrow();
    });
  });
});
