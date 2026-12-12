import { z } from 'zod';

const MAX_BCRYPT_PASSWORD_BYTES = 72;

function createBasePasswordSchema(minLength: number, minMessage: string) {
  return z
    .string({
      required_error: 'Password is required.',
      invalid_type_error: 'Password must be a string.',
    })
    .min(minLength, minMessage)
    .refine(
      (value) => Buffer.byteLength(value, 'utf8') <= MAX_BCRYPT_PASSWORD_BYTES,
      `Password must not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes.`,
    );
}

export const registerSchema = z
  .object({
    name: z
      .string({
        required_error: 'Name is required.',
        invalid_type_error: 'Name must be a string.',
      })
      .trim()
      .min(2, 'Name must be between 2 and 100 characters.')
      .max(100, 'Name must be between 2 and 100 characters.'),
    email: z
      .string({
        required_error: 'Email is required.',
        invalid_type_error: 'Email must be a string.',
      })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address.'),
    password: createBasePasswordSchema(
      8,
      'Password must be at least 8 characters long.',
    ),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z
      .string({
        required_error: 'Email is required.',
        invalid_type_error: 'Email is required.',
      })
      .trim()
      .toLowerCase()
      .email('Please provide a valid email address.'),
    password: createBasePasswordSchema(1, 'Password is required.'),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
