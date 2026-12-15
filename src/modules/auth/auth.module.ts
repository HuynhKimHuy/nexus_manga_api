import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthAttemptGuard } from './guards/auth-attempt.guard.js';
import { AuthorizationGuard } from './guards/authorization.guard.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserSession } from './entities/user-session.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './service/auth.service.js';
import { TokenService } from './service/token.service.js';
import { SessionService } from './service/session.service.js';
import { SessionRepo } from './repositories/session.repo.js';
import { RefreshTokenRepo } from './repositories/refresh-token.repo.js';

@Module({
  imports: [
    ConfigModule,
    UsersModule,
    TypeOrmModule.forFeature([UserSession, RefreshToken]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService): JwtModuleOptions => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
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
    SessionService,
    SessionRepo,
    RefreshTokenRepo,
  ],
})
export class AuthModule {}
