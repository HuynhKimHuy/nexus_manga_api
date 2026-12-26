import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthAttemptGuard } from './guards/auth-attempt.guard.js';
import { AuthorizationGuard } from './guards/authorization.guard.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './service/auth.service.js';
import { TokenService } from './service/token.service.js';

@Module({
  imports: [
    ConfigModule,
    UsersModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService): JwtModuleOptions => ({
        privateKey: Buffer.from(
          config.getOrThrow<string>('JWT_ACCESS_PRIVATE_KEY_BASE64'),
          'base64',
        ).toString('utf8'),
        publicKey: Buffer.from(
          config.getOrThrow<string>('JWT_ACCESS_PUBLIC_KEY_BASE64'),
          'base64',
        ).toString('utf8'),
        signOptions: {
          algorithm: 'RS256',
          expiresIn: config.getOrThrow<number>('JWT_ACCESS_EXPIRES_IN'),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthAttemptGuard,
    { provide: APP_GUARD, useExisting: AuthAttemptGuard },
    AuthorizationGuard,
    { provide: APP_GUARD, useExisting: AuthorizationGuard },
    JwtAuthGuard,
    AuthService,
    TokenService,
  ],
})
export class AuthModule {}
