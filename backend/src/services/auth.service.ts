import bcrypt from 'bcrypt';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { AuthenticatedUser } from '../types/express';
import { AppError } from '../utils/app-error';
import { signAccessToken } from '../utils/jwt';
import type { LoginInput, RegisterInput } from '../validators/auth.validator';

const BCRYPT_SALT_ROUNDS = 10;

const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
} as const;

export interface AuthResponseData {
  user: AuthenticatedUser;
  token: string;
}

/**
 * Registers a new regular USER account and returns a safe user profile with an access token.
 */
export async function registerUser(
  input: RegisterInput,
): Promise<AuthResponseData> {
  const existingUser = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existingUser) {
    throw new AppError(
      409,
      'EMAIL_ALREADY_EXISTS',
      'An account with this email already exists.',
    );
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

  let createdUser: AuthenticatedUser;
  try {
    createdUser = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: Role.USER,
      },
      select: SAFE_USER_SELECT,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
      );
    }
    throw error;
  }

  const token = signAccessToken(createdUser.id);

  return {
    user: createdUser,
    token,
  };
}

/**
 * Authenticates an existing user (USER or ADMIN) by email and password.
 */
export async function loginUser(input: LoginInput): Promise<AuthResponseData> {
  const userRecord = await prisma.user.findUnique({
    where: { email: input.email },
    select: {
      ...SAFE_USER_SELECT,
      passwordHash: true,
    },
  });

  if (!userRecord) {
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      'Invalid email or password.',
    );
  }

  const isPasswordValid = await bcrypt.compare(
    input.password,
    userRecord.passwordHash,
  );

  if (!isPasswordValid) {
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      'Invalid email or password.',
    );
  }

  const token = signAccessToken(userRecord.id);

  return {
    user: {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      role: userRecord.role,
    },
    token,
  };
}
