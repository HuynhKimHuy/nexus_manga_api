import { z } from 'zod';
import { createUserProfileSchema } from './create-user-profile.dto.js';

export const updateUserProfileSchema = createUserProfileSchema
  .omit({ userId: true })
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

export type UpdateUserProfileDto = z.infer<typeof updateUserProfileSchema>;
