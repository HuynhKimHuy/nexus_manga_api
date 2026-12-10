import type { CookieOptions } from 'express';

export const REFRESH_COOKIE_NAME = 'refreshToken';

export function getRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    // Read after bootstrap has loaded .env, rather than at module import time.
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  };
}
