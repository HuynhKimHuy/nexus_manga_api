import { z } from 'zod';

// Identity comes from the Bearer token, so logout accepts no user/session fields.
export const logoutSchema = z.strictObject({}).optional();

export type LogoutDto = z.infer<typeof logoutSchema>;
