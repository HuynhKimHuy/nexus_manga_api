import { vietnamDateTimeSchema } from '../../../common/dto/vietnam-datetime.dto.js';
import { z } from 'zod';
import { UserRole, UserStatus } from '../enums/user.enum.js';

export const userResponseSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  role: z.enum(UserRole),
  status: z.enum(UserStatus),
  emailVerifiedAt: vietnamDateTimeSchema.nullable(),
  createdAt: vietnamDateTimeSchema,
  updatedAt: vietnamDateTimeSchema,
});

export type UserResponse = z.infer<typeof userResponseSchema>;
