import { z } from 'zod';

export const accessTokenClaimsSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
});

export type AccessTokenClaimsDto = z.infer<typeof accessTokenClaimsSchema>;
