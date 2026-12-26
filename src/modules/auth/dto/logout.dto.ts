import { z } from 'zod';

// Logout only clears the browser cookie and accepts no account identifiers.
export const logoutSchema = z.strictObject({}).optional();

export type LogoutDto = z.infer<typeof logoutSchema>;
