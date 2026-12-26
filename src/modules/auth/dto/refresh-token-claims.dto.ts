import { z } from 'zod';

export const refreshTokenClaimsSchema = z.strictObject({
  sub: z.uuid(),
  tokenUse: z.literal('refresh'),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
});

export type RefreshTokenClaimsDto = z.infer<typeof refreshTokenClaimsSchema>;
