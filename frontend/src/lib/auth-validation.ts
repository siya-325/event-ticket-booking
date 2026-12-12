export const MAX_BCRYPT_PASSWORD_BYTES = 72;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const utf8Encoder = new TextEncoder();

export function getUtf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface LoginValidationErrors {
  email?: string;
  password?: string;
}

export function validateLoginFields(
  email: string,
  password: string,
): LoginValidationErrors {
  const errors: LoginValidationErrors = {};
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !EMAIL_PATTERN.test(normalizedEmail)) {
    errors.email = 'Please provide a valid email address.';
  }

  if (password.length < 1) {
    errors.password = 'Password is required.';
  } else if (getUtf8ByteLength(password) > MAX_BCRYPT_PASSWORD_BYTES) {
    errors.password = `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`;
  }

  return errors;
}

export interface RegisterValidationErrors {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function validateRegisterFields(fields: {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}): RegisterValidationErrors {
  const errors: RegisterValidationErrors = {};
  const trimmedName = fields.name.trim();
  const normalizedEmail = normalizeEmail(fields.email);

  if (trimmedName.length < 2 || trimmedName.length > 100) {
    errors.name = 'Name must be between 2 and 100 characters.';
  }

  if (!normalizedEmail || !EMAIL_PATTERN.test(normalizedEmail)) {
    errors.email = 'Please provide a valid email address.';
  }

  if (fields.password.length < 8) {
    errors.password = 'Password must be at least 8 characters long.';
  } else if (getUtf8ByteLength(fields.password) > MAX_BCRYPT_PASSWORD_BYTES) {
    errors.password = `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`;
  }

  if (fields.confirmPassword !== fields.password) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}
