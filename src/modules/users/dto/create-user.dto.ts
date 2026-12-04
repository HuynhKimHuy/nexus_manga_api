import { z } from 'zod';
import { UserRole, UserStatus } from '../enums/user.enum.js';

// Internal persistence input: passwordHash must already be hashed by the service.
export const createUserSchema = z.strictObject({
  email: z
    .string()
    .max(255)
    .pipe(z.email())
    .refine((email) => email === email.trim().toLowerCase(), {
      message: 'Email must be trimmed and lowercase',
    }),
  passwordHash: z.string().min(1).max(255).nullable().optional(),
  googleSub: z
    .string()
    .min(1)
    .max(255)
    .refine((value) => value.trim().length > 0, {
      message: 'Google subject must not be blank',
    })
    .nullable()
    .optional(),
  role: z.enum(UserRole).optional(),
  status: z.enum(UserStatus).optional(),
  emailVerifiedAt: z.date().nullable().optional(),
});

export type CreateUserDto = z.infer<typeof createUserSchema>;
