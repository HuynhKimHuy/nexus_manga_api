import { z } from 'zod';

export const listUsersQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().min(1).max(255).optional(),
});

export type ListUsersQueryDto = z.infer<typeof listUsersQuerySchema>;
