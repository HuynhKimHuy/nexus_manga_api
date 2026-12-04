import { z } from 'zod';

export const createUserProfileSchema = z.strictObject({
  userId: z.uuid(),
  displayName: z.string().trim().min(1).max(100),
  avatarUrl: z.string().trim().max(500).pipe(z.httpUrl()).nullable().optional(),
  bio: z.string().trim().nullable().optional(),
});

export type CreateUserProfileDto = z.infer<typeof createUserProfileSchema>;
