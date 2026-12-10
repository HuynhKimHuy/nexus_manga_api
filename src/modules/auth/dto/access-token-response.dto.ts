import { z } from 'zod';

export const accessTokenResponseSchema = z.strictObject({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z
    .number()
    .int()
    .positive()
    .meta({ description: 'Lifetime in seconds' }),
});

export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;
