import { z } from 'zod';

export const updateUserProfileSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(500)
      .pipe(z.httpUrl())
      .nullable()
      .optional(),
    bio: z.string().trim().nullable().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

export type UpdateUserProfileDto = z.infer<typeof updateUserProfileSchema>;
