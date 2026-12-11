import jwt, { type JwtPayload } from 'jsonwebtoken';
import { z } from 'zod';
import { getJwtConfig } from '../config/env';

const uuidSchema = z.string().uuid();

export interface VerifiedAccessToken {
  sub: string;
  exp: number;
  iat?: number;
}

/**
 * Signs an HS256 JWT access token with only the user UUID (`sub`) and expiration (`exp`).
 */
export function signAccessToken(userId: string): string {
  const validUserId = uuidSchema.parse(userId);
  const config = getJwtConfig();

  return jwt.sign({ sub: validUserId }, config.secret, {
    algorithm: 'HS256',
    expiresIn: config.expiresIn,
  });
}

/**
 * Verifies an HS256 JWT access token and validates its `sub` UUID and `exp` claims.
 */
export function verifyAccessToken(token: string): VerifiedAccessToken {
  const config = getJwtConfig();
  const decoded = jwt.verify(token, config.secret, {
    algorithms: ['HS256'],
  });

  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    Array.isArray(decoded)
  ) {
    throw new Error('Invalid token payload.');
  }

  const payload = decoded as JwtPayload;

  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    throw new Error('Token is missing a valid exp claim.');
  }

  const parsedSub = uuidSchema.safeParse(payload.sub);
  if (!parsedSub.success) {
    throw new Error('Token subject is missing or not a valid UUID.');
  }

  return {
    sub: parsedSub.data,
    exp: payload.exp,
    ...(typeof payload.iat === 'number' ? { iat: payload.iat } : {}),
  };
}
