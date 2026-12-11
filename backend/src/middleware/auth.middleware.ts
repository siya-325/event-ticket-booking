import { Role } from '@prisma/client';
import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma';
import type { AuthenticatedUser } from '../types/express';
import { AppError } from '../utils/app-error';
import { asyncHandler } from '../utils/async-handler';
import { verifyAccessToken, type VerifiedAccessToken } from '../utils/jwt';

export type FindUserById = (id: string) => Promise<AuthenticatedUser | null>;

const defaultFindUserById: FindUserById = (id) =>
  prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

function extractBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2) {
    return null;
  }

  const [scheme, token] = parts;
  if (scheme.toLowerCase() !== 'bearer' || !token) {
    return null;
  }

  return token;
}

/**
 * Creates authentication middleware that verifies the Bearer JWT and loads the user from PostgreSQL.
 */
export function createAuthenticateMiddleware(
  findUserById: FindUserById = defaultFindUserById,
): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
    }

    let payload: VerifiedAccessToken;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Invalid or expired authentication token.',
      );
    }

    const user = await findUserById(payload.sub);

    if (!user) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Authentication token is no longer valid.',
      );
    }

    req.user = user;
    next();
  });
}

/**
 * Verifies the Bearer JWT access token and loads the current user from PostgreSQL.
 */
export const authenticate: RequestHandler = createAuthenticateMiddleware();

/**
 * Ensures the authenticated user holds the ADMIN role as verified from PostgreSQL.
 */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
    return;
  }

  if (req.user.role !== Role.ADMIN) {
    next(
      new AppError(403, 'FORBIDDEN', 'Administrator privileges are required.'),
    );
    return;
  }

  next();
};
