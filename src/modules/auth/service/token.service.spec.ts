import { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import {
  makeTestJwt,
  otherTestJwtKeys,
} from '../../../../test/fixtures/jwt.js';
import { vi } from 'vitest';
import { TokenService } from './token.service.js';
import type { RefreshTokenClaimsDto } from '../dto/refresh-token-claims.dto.js';

describe.each(['access', 'refresh'] as const)(
  'TokenService %s JWT',
  (tokenUse) => {
    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const jwt = makeTestJwt();
    const service = new TokenService(
      jwt,
      new ConfigService({
        JWT_ACCESS_EXPIRES_IN: 900,
        JWT_REFRESH_EXPIRES_IN: 3600,
      }),
    );
    const sign = (id: string) =>
      tokenUse === 'access'
        ? service.signAccessToken(id)
        : service.signRefreshToken(id);
    const verify = (token: string) =>
      tokenUse === 'access'
        ? service.verifyAccessToken(token)
        : service.verifyRefreshToken(token);

    it('signs and verifies RS256 claims with the configured lifetime', async () => {
      const token = await sign(userId);
      const claims = await verify(token);

      expect(jwt.decode(token, { complete: true }).header.alg).toBe('RS256');
      expect(claims).toMatchObject({ sub: userId, tokenUse });
      expect(claims.exp - claims.iat).toBe(tokenUse === 'access' ? 900 : 3600);
      expect(claims).not.toHaveProperty('sid');
    });

    it('rejects the other token type even when the signature is valid', async () => {
      const token =
        tokenUse === 'access'
          ? await service.signRefreshToken(userId)
          : await service.signAccessToken(userId);

      await expect(verify(token)).rejects.toMatchObject({ name: 'ZodError' });
    });

    it('rejects tokens signed with another RSA key pair', async () => {
      const token = await makeTestJwt(otherTestJwtKeys).signAsync({
        sub: userId,
        tokenUse,
      });

      await expect(verify(token)).rejects.toMatchObject({
        name: 'JsonWebTokenError',
      });
    });

    it('rejects expired tokens', async () => {
      const token = await jwt.signAsync(
        { sub: userId, tokenUse },
        { expiresIn: -1 },
      );

      await expect(verify(token)).rejects.toMatchObject({
        name: 'TokenExpiredError',
      });
    });
  },
);

describe('TokenService refresh tokens', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const payload = {
    sub: userId,
    tokenUse: 'refresh',
    iat: 1_800_000_000,
    exp: 1_802_592_000,
  } satisfies RefreshTokenClaimsDto;
  let jwt: JwtService;
  let service: TokenService;

  beforeEach(() => {
    jwt = makeTestJwt();
    service = new TokenService(
      jwt,
      new ConfigService({
        JWT_ACCESS_EXPIRES_IN: 900,
        JWT_REFRESH_EXPIRES_IN: 2_592_000,
      }),
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('signs refresh claims with the refresh lifetime rather than the access lifetime', async () => {
    const sign = vi.spyOn(jwt, 'signAsync').mockResolvedValue('refresh-jwt');

    await expect(service.signRefreshToken(userId)).resolves.toBe('refresh-jwt');
    expect(sign).toHaveBeenCalledExactlyOnceWith(
      { sub: userId, tokenUse: 'refresh' },
      { expiresIn: 2_592_000 },
    );
  });

  it('propagates signing failures', async () => {
    const error = new Error('Cannot sign refresh token');
    vi.spyOn(jwt, 'signAsync').mockRejectedValue(error);

    await expect(service.signRefreshToken(userId)).rejects.toBe(error);
  });

  it('returns the verified refresh claims after asynchronous JWT verification', async () => {
    const verify = vi.spyOn(jwt, 'verifyAsync').mockResolvedValue(payload);

    await expect(service.verifyRefreshToken('refresh-jwt')).resolves.toEqual(
      payload,
    );
    expect(verify).toHaveBeenCalledExactlyOnceWith('refresh-jwt');
  });

  it.each([
    { ...payload, tokenUse: 'access' },
    { ...payload, tokenUse: undefined },
    { ...payload, sub: undefined },
    { ...payload, iat: undefined },
    { ...payload, exp: undefined },
    { ...payload, exp: '1802592000' },
    { ...payload, sid: 'unexpected-session-id' },
  ])('rejects invalid refresh claims: %j', async (claims) => {
    vi.spyOn(jwt, 'verifyAsync').mockResolvedValue(claims);

    await expect(
      service.verifyRefreshToken('invalid-claims-jwt'),
    ).rejects.toThrow();
  });

  it.each(['jwt expired', 'invalid signature', 'jwt malformed'])(
    'propagates JWT verification errors: %s',
    async (message) => {
      const error = new Error(message);
      const verification = Promise.reject(error);
      // Observe the rejection even if the implementation forgets to await it.
      void verification.catch(() => undefined);
      vi.spyOn(jwt, 'verifyAsync').mockReturnValue(verification);

      await expect(service.verifyRefreshToken('invalid-jwt')).rejects.toBe(
        error,
      );
    },
  );
});
