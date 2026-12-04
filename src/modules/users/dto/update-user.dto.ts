import { z } from 'zod';
import { createUserSchema } from './create-user.dto.js';

// Internal privileged input; do not bind this schema directly to a public endpoint.
export const updateUserSchema = createUserSchema
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

export type UpdateUserDto = z.infer<typeof updateUserSchema>;
