import { ConfigService } from '@nestjs/config';
import { makeTestJwt } from '../../../../test/fixtures/jwt.js';
import { TokenService } from '../service/token.service.js';
import {
  cookieAuthBodySchema,
  refreshTokenCookieSchema,
} from './refresh.dto.js';

describe('refresh DTO', () => {
  it('accepts a signed refresh JWT from TokenService', async () => {
    const tokens = new TokenService(
      makeTestJwt(),
      new ConfigService({ JWT_REFRESH_EXPIRES_IN: 3600 }),
    );
    const token = await tokens.signRefreshToken(
      '550e8400-e29b-41d4-a716-446655440000',
    );

    expect(refreshTokenCookieSchema.parse(token)).toBe(token);
  });

  it.each([
    undefined,
    null,
    {},
    '',
    'opaque-refresh-token',
    'header.payload',
    'header..signature',
    '.payload.signature',
    'header.payload.',
    'header.payload.signature.extra',
    'header.payload.invalid signature',
    'header.payload.signature=',
    `${'a'.repeat(2048)}.payload.signature`,
  ])('rejects an invalid refresh cookie: %j', (token) => {
    expect(refreshTokenCookieSchema.safeParse(token).success).toBe(false);
  });

  it('allows an absent or empty body and rejects tokens supplied in the body', () => {
    expect(cookieAuthBodySchema.safeParse(undefined).success).toBe(true);
    expect(cookieAuthBodySchema.safeParse({}).success).toBe(true);
    expect(
      cookieAuthBodySchema.safeParse({
        refreshToken: 'header.payload.signature',
      }).success,
    ).toBe(false);
  });
});
