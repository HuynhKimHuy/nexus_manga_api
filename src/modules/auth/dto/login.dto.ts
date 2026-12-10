import { z } from 'zod';

export const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(255).pipe(z.email()),
  password: z
    .string()
    .min(1)
    .max(128)
    .meta({ format: 'password', writeOnly: true }),
});

export type LoginDto = z.infer<typeof loginSchema>;
