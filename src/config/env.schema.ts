import { z } from 'zod';

export const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535),
  POSTGRES_HOST: z.string().min(1),
  POSTGRES_PORT: z.coerce.number().int().min(1).max(65535),
  POSTGRES_DB: z.string().min(1),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),

  JWT_ACCESS_PRIVATE_KEY_BASE64: z.string().trim().min(32),
  JWT_ACCESS_PUBLIC_KEY_BASE64: z.string().trim().min(32),

  JWT_ACCESS_EXPIRES_IN: z.coerce.number().int().positive(),
  JWT_REFRESH_EXPIRES_IN: z.coerce.number().int().positive().default(2592000),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
});
