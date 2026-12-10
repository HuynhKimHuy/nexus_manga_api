import { vietnamDateTimeSchema } from '../../../common/dto/vietnam-datetime.dto.js';
import { z } from 'zod';

export const userProfileResponseSchema = z.strictObject({
  userId: z.uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
  createdAt: vietnamDateTimeSchema,
  updatedAt: vietnamDateTimeSchema,
});

export type UserProfileResponse = z.infer<typeof userProfileResponseSchema>;
