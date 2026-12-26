import { z } from 'zod';

export const accessTokenClaimsSchema = z.strictObject({
  sub: z.uuid(),
  tokenUse: z.literal('access'),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
});

export type AccessTokenClaimsDto = z.infer<typeof accessTokenClaimsSchema>;
