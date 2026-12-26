import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { envSchema } from '../../config/env.schema.js';
import { UsersModule } from '../users/users.module.js';
import { UserService } from '../users/services/user.service.js';
import { AuthModule } from './auth.module.js';
import { AuthService } from './service/auth.service.js';
import { TokenService } from './service/token.service.js';
import {
  testJwtKeys,
  otherTestJwtKeys,
  makeTestJwt,
} from '../../../test/fixtures/jwt.js';

@Module({
  providers: [{ provide: UserService, useValue: {} }],
  exports: [UserService],
})
class TestUsersModule {}

describe('AuthModule JWT configuration', () => {
  const { privateKey, publicKey } = testJwtKeys;
  const otherKeys = otherTestJwtKeys;

  it('signs and verifies RS256 tokens using Base64-encoded keys and lifetime in seconds', async () => {
    const config = envSchema
      .pick({
        JWT_ACCESS_PRIVATE_KEY_BASE64: true,
        JWT_ACCESS_PUBLIC_KEY_BASE64: true,
        JWT_ACCESS_EXPIRES_IN: true,
      })
      .parse({
        JWT_ACCESS_PRIVATE_KEY_BASE64:
          Buffer.from(privateKey).toString('base64'),
        JWT_ACCESS_PUBLIC_KEY_BASE64: Buffer.from(publicKey).toString('base64'),
        JWT_ACCESS_EXPIRES_IN: '900',
      });
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideModule(UsersModule)
      .useModule(TestUsersModule)
      .overrideProvider(AuthService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(config))
      .compile();

    try {
      const jwt = module.get(JwtService);
      const tokens = module.get(TokenService);
      const sub = '550e8400-e29b-41d4-a716-446655440000';
      const token = await tokens.signAccessToken(sub);
      const payload = await tokens.verifyAccessToken(token);
      expect(jwt.decode(token, { complete: true }).header.alg).toBe('RS256');
      expect(payload.sub).toBe(sub);
      expect(payload.tokenUse).toBe('access');
      expect(payload).not.toHaveProperty('sid');
      expect(payload.exp - payload.iat).toBe(900);
      expect(tokens.getAccessTokenExpiresIn()).toBe(payload.exp - payload.iat);
      await expect(
        new JwtService({ publicKey }).verifyAsync(token, {
          algorithms: ['RS256'],
        }),
      ).resolves.toEqual(payload);
      await expect(
        new JwtService({ publicKey: otherKeys.publicKey }).verifyAsync(token, {
          algorithms: ['RS256'],
        }),
      ).rejects.toThrow();
      const otherToken = await makeTestJwt(otherKeys).signAsync({
        sub,
        tokenUse: 'access',
      });
      await expect(tokens.verifyAccessToken(otherToken)).rejects.toThrow();
      const expiredToken = await jwt.signAsync(
        { sub, tokenUse: 'access' },
        { expiresIn: -1 },
      );
      await expect(tokens.verifyAccessToken(expiredToken)).rejects.toThrow();
    } finally {
      await module.close();
    }
  });
});
