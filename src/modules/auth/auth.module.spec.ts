import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserSession } from './entities/user-session.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { envSchema } from '../../config/env.schema.js';
import { UsersModule } from '../users/users.module.js';
import { UserService } from '../users/services/user.service.js';
import { AuthModule } from './auth.module.js';
import { AuthService } from './service/auth.service.js';
import { TokenService } from './service/token.service.js';
import { SessionService } from './service/session.service.js';

@Module({
  providers: [{ provide: UserService, useValue: {} }],
  exports: [UserService],
})
class TestUsersModule {}

describe('AuthModule JWT configuration', () => {
  it('signs and verifies tokens using the configured secret and lifetime in seconds', async () => {
    const config = envSchema
      .pick({
        JWT_ACCESS_SECRET: true,
        JWT_ACCESS_EXPIRES_IN: true,
      })
      .parse({
        JWT_ACCESS_SECRET: 'test-secret-with-at-least-32-characters',
        JWT_ACCESS_EXPIRES_IN: '900',
      });
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideModule(UsersModule)
      .useModule(TestUsersModule)
      .overrideProvider(AuthService)
      .useValue({})
      .overrideProvider(SessionService)
      .useValue({})
      .overrideProvider(getRepositoryToken(UserSession))
      .useValue({})
      .overrideProvider(getRepositoryToken(RefreshToken))
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(config))
      .compile();

    try {
      const jwt = module.get(JwtService);
      const tokens = module.get(TokenService);
      const sub = '550e8400-e29b-41d4-a716-446655440000';
      const sid = '550e8400-e29b-41d4-a716-446655440001';
      const token = await tokens.signAccessToken(sub, sid);
      const payload = await tokens.verifyAccessToken(token);
      expect(payload.sub).toBe(sub);
      expect(payload.sid).toBe(sid);
      expect(payload.exp - payload.iat).toBe(900);
      expect(tokens.getAccessTokenExpiresIn()).toBe(payload.exp - payload.iat);
      await expect(
        new JwtService({ secret: config.JWT_ACCESS_SECRET }).verifyAsync(token),
      ).resolves.toEqual(payload);
      await expect(
        new JwtService({ secret: 'different-secret' }).verifyAsync(token),
      ).rejects.toThrow();
      const forgedToken = await new JwtService({
        secret: 'different-secret',
      }).signAsync({ sub });
      await expect(tokens.verifyAccessToken(forgedToken)).rejects.toThrow();
      const expiredToken = await jwt.signAsync({ sub }, { expiresIn: -1 });
      await expect(tokens.verifyAccessToken(expiredToken)).rejects.toThrow();
    } finally {
      await module.close();
    }
  });
});
