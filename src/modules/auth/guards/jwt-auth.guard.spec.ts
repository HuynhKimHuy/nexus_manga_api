import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import {
  makeTestJwt,
  otherTestJwtKeys,
} from '../../../../test/fixtures/jwt.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';
import { TokenService } from '../service/token.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { AccessTokenClaimsDto } from '../dto/access-token-claims.dto.js';

describe('JwtAuthGuard access tokens', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const jwt = makeTestJwt();
  const tokens = new TokenService(jwt, new ConfigService());
  const guard = new JwtAuthGuard(tokens);

  function setup(authorization?: string) {
    const request = { headers: { authorization } } as AuthenticatedRequest;
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { request, context };
  }

  afterEach(() => vi.restoreAllMocks());

  it('authenticates a signed access JWT without a session ID', async () => {
    const token = await tokens.signAccessToken(userId);
    const claims: AccessTokenClaimsDto = await tokens.verifyAccessToken(token);
    const { request, context } = setup(`bEaReR ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(claims);
    expect(request.user).toEqual({
      sub: userId,
      tokenUse: 'access',
      iat: expect.any(Number),
      exp: expect.any(Number),
    });
    expect(request.user).not.toHaveProperty('sid');
  });

  it.each([undefined, 'Basic credentials', 'Bearer', 'Bearer token extra'])(
    'rejects missing or malformed authorization: %s',
    async (authorization) => {
      const verify = vi.spyOn(tokens, 'verifyAccessToken');
      const { context } = setup(authorization);

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        status: 401,
      });
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['refresh token', { sub: userId, tokenUse: 'refresh' }],
    ['missing token use', { sub: userId }],
    ['invalid user ID', { sub: 'invalid', tokenUse: 'access' }],
    ['legacy session token', { sub: userId, sid: userId }],
    [
      'access token with a legacy session ID',
      { sub: userId, tokenUse: 'access', sid: userId },
    ],
  ])('rejects %s claims', async (_label, claims) => {
    const token = await jwt.signAsync(claims);
    const { request, context } = setup(`Bearer ${token}`);

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
    });
    expect(request.user).toBeUndefined();
  });

  it.each(['iat', 'exp'] as const)(
    'rejects a signed access JWT without %s',
    async (missingClaim) => {
      const signer = makeTestJwt(undefined, null);
      const token = await signer.signAsync(
        {
          sub: userId,
          tokenUse: 'access',
          ...(missingClaim === 'iat'
            ? { exp: Math.floor(Date.now() / 1000) + 900 }
            : {}),
        },
        { noTimestamp: missingClaim === 'iat' },
      );
      const { request, context } = setup(`Bearer ${token}`);

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        status: 401,
      });
      expect(request.user).toBeUndefined();
    },
  );

  it.each(['expired', 'wrong-signature', 'malformed'])(
    'maps an %s JWT to unauthorized',
    async (state) => {
      const signer =
        state === 'wrong-signature' ? makeTestJwt(otherTestJwtKeys) : jwt;
      const token =
        state === 'malformed'
          ? 'invalid-jwt'
          : await signer.signAsync(
              { sub: userId, tokenUse: 'access' },
              { expiresIn: state === 'expired' ? -1 : 900 },
            );
      const { request, context } = setup(`Bearer ${token}`);

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        status: 401,
      });
      expect(request.user).toBeUndefined();
    },
  );
});
