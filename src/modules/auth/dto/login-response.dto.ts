import { z } from 'zod';
import { userResponseSchema } from '../../users/dto/user-response.dto.js';
import { accessTokenResponseSchema } from './access-token-response.dto.js';

export const loginResponseSchema = accessTokenResponseSchema.extend({
  user: userResponseSchema,
});

export type LoginResponse = z.infer<typeof loginResponseSchema>;
