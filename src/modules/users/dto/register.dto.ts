import { z } from 'zod';

export const registerSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(255).pipe(z.email()),
  password: z
    .string()
    .min(8)
    .max(128)
    .meta({ format: 'password', writeOnly: true }),
});

export type RegisterDto = z.infer<typeof registerSchema>;
