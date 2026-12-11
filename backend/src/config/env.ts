import type { SignOptions } from 'jsonwebtoken';

const MIN_JWT_SECRET_BYTES = 32;
const DEFAULT_JWT_EXPIRES_IN: NonNullable<SignOptions['expiresIn']> = '24h';
const DURATION_PATTERN = /^(\d+)(ms|s|m|h|d|w|y)$/i;
const NUMERIC_DURATION_PATTERN = /^\d+$/;
const REPEATED_SIMPLE_CHAR_PATTERN = /^([a-zA-Z0-9_-])\1+$/;

const INSECURE_PLACEHOLDER_PATTERNS = [
  'replace_with',
  'replace-with',
  'changeme',
  'placeholder',
  'your-secret',
  'your_secret',
  'your-jwt-secret',
  'your_jwt_secret',
  'example',
  'test-secret',
  'test_secret',
  'dev-secret',
  'dev_secret',
  'default-secret',
  'default_secret',
  'insecure',
  'secret-key',
  'secret_key',
  'jwt-secret',
  'jwt_secret',
];

export interface JwtConfig {
  secret: string;
  expiresIn: NonNullable<SignOptions['expiresIn']>;
}

function isInsecurePlaceholderSecret(secret: string): boolean {
  const normalized = secret.trim().toLowerCase();

  if (REPEATED_SIMPLE_CHAR_PATTERN.test(secret)) {
    return true;
  }

  return INSECURE_PLACEHOLDER_PATTERNS.some((pattern) =>
    normalized.includes(pattern),
  );
}

function parseJwtExpiresIn(
  rawExpiresIn: string | undefined,
): NonNullable<SignOptions['expiresIn']> {
  if (rawExpiresIn === undefined || rawExpiresIn.trim() === '') {
    return DEFAULT_JWT_EXPIRES_IN;
  }

  const trimmed = rawExpiresIn.trim();

  if (NUMERIC_DURATION_PATTERN.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isSafeInteger(seconds) || seconds <= 0) {
      throw new Error(
        'JWT_EXPIRES_IN numeric value must be a positive integer.',
      );
    }
    return seconds;
  }

  const match = DURATION_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      'JWT_EXPIRES_IN must be a positive integer or duration string (e.g. "24h", "1d", "1h").',
    );
  }

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('JWT_EXPIRES_IN duration must be greater than zero.');
  }

  return trimmed as NonNullable<SignOptions['expiresIn']>;
}

/**
 * Validates JWT configuration from the supplied environment object.
 * Fails fast on missing, whitespace-only, short (<32 UTF-8 bytes), or placeholder secrets.
 * Note: Minimum byte length alone does not guarantee sufficient cryptographic entropy;
 * generate secrets with `openssl rand -hex 32`.
 */
export function validateJwtConfig(
  env: NodeJS.ProcessEnv = process.env,
): JwtConfig {
  const secret = env.JWT_SECRET;

  if (typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error(
      'JWT_SECRET environment variable is required and must not be empty or whitespace.',
    );
  }

  const byteLength = Buffer.byteLength(secret, 'utf8');
  if (byteLength < MIN_JWT_SECRET_BYTES) {
    throw new Error(
      `JWT_SECRET must be at least ${MIN_JWT_SECRET_BYTES} UTF-8 bytes. Generate one with: openssl rand -hex 32`,
    );
  }

  if (isInsecurePlaceholderSecret(secret)) {
    throw new Error(
      'JWT_SECRET must not use an insecure placeholder or predictable value. Generate one with: openssl rand -hex 32',
    );
  }

  const expiresIn = parseJwtExpiresIn(env.JWT_EXPIRES_IN);

  return {
    secret,
    expiresIn,
  };
}

/**
 * Returns validated JWT configuration from `process.env`.
 */
export function getJwtConfig(): JwtConfig {
  return validateJwtConfig(process.env);
}
