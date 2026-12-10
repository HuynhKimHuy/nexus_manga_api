import type { RefreshResult } from '../types/refresh.type.js';
import type { AccessTokenResponse } from '../dto/access-token-response.dto.js';
import { Injectable } from '@nestjs/common';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { UserStatus } from '../../users/enums/user.enum.js';
import { UserService } from '../../users/services/user.service.js';
import { PasswordHashService } from '../../users/services/password-hash.service.js';
import { toUserResponse } from '../../users/mappers/user-response.mapper.js';
import type { UserResponse } from '../../users/dto/user-response.dto.js';
import type { LoginDto } from '../dto/login.dto.js';
import type { LoginResult } from '../types/login.type.js';
import { TokenService } from './token.service.js';
import { SessionService } from './session.service.js';
import { RefreshTokenRepo } from '../repositories/refresh-token.repo.js';
import { SessionRepo } from '../repositories/session.repo.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly passwordHash: PasswordHashService,
    private readonly tokenService: TokenService,
    private readonly sessionService: SessionService,
    private readonly refreshTokenRepo: RefreshTokenRepo,
    private readonly sessionRepo: SessionRepo,
  ) {}

  //regisAcessToken
  private async regisAccessToken(
    userId: string,
    sessionId: string,
  ): Promise<AccessTokenResponse> {
    return {
      accessToken: await this.tokenService.signAccessToken(userId, sessionId),
      tokenType: 'Bearer',
      expiresIn: this.tokenService.getAccessTokenExpiresIn(),
    };
  }

  async revokeByRefreshToken(rawToken: string): Promise<void> {
    const tokenHash = this.tokenService.hashRefreshToken(rawToken);
    const token = await this.refreshTokenRepo.findByHash(tokenHash);
    if (!token) return;

    await this.sessionRepo.revokeById(token.sessionId);
  }

  async validateCredentials(dto: LoginDto): Promise<UserResponse> {
    const { email, password } = dto;
    const user = await this.userService.findByEmailWithPassword(email);
    if (!user?.passwordHash) {
      throw new BusinessException(ErrorCode.UNAUTHORIZED);
    }

    const valid = await this.passwordHash.verify(password, user.passwordHash);
    if (!valid) {
      throw new BusinessException(ErrorCode.UNAUTHORIZED);
    }
    if (user.status === UserStatus.BANNED) {
      throw new BusinessException(ErrorCode.FORBIDDEN);
    }

    return toUserResponse(user);
  }
  async login(dto: LoginDto): Promise<LoginResult> {
    const user = await this.validateCredentials(dto);
    const session = await this.sessionService.createSession(user.id);
    const tokens = await this.regisAccessToken(user.id, session.sessionId);

    return {
      response: { ...tokens, user },
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
    };
  }

  async refresh(rawToken: string): Promise<RefreshResult> {
    const session = await this.sessionService.rotateRefreshToken(rawToken);
    const user = await this.userService
      .findById(session.userId)
      .catch((error: unknown) => {
        if (
          error instanceof BusinessException &&
          error.code === ErrorCode.USER_NOT_FOUND
        ) {
          throw new BusinessException(ErrorCode.UNAUTHORIZED);
        }
        throw error;
      });
    if (user.status === UserStatus.BANNED) {
      throw new BusinessException(ErrorCode.FORBIDDEN);
    }

    return {
      response: await this.regisAccessToken(user.id, session.sessionId),
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
    };
  }

  async logout(userId: string): Promise<void> {
    await this.sessionRepo.revokeByUserId(userId);
  }
}
