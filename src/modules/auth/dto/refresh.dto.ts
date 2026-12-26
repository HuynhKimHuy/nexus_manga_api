import { z } from 'zod';

export const refreshTokenCookieSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

export const cookieAuthBodySchema = z.strictObject({}).optional();
export type CookieAuthBodyDto = z.infer<typeof cookieAuthBodySchema>;
