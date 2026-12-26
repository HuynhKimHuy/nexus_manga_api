import type { RefreshResult } from '../types/refresh.type.js';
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

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly passwordHash: PasswordHashService,
    private readonly tokenService: TokenService,
  ) {}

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
    const accessToken = await this.tokenService.signAccessToken(user.id);
    const refreshToken = await this.tokenService.signRefreshToken(user.id);
    const claim = await this.tokenService.verifyRefreshToken(refreshToken);
    return {
      response: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: this.tokenService.getAccessTokenExpiresIn(),
        user,
      },
      refreshToken,
      expiresAt: new Date(claim.exp * 1000),
    };
  }

  async refresh(rawToken: string): Promise<RefreshResult> {
    const claim = await this.tokenService
      .verifyRefreshToken(rawToken)
      .catch(() => {
        throw new BusinessException(ErrorCode.UNAUTHORIZED);
      });
    const user = await this.userService
      .findById(claim.sub)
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
      response: {
        accessToken: await this.tokenService.signAccessToken(user.id),
        tokenType: 'Bearer',
        expiresIn: this.tokenService.getAccessTokenExpiresIn(),
      },
      refreshToken: rawToken,
      expiresAt: new Date(claim.exp * 1000),
    };
  }
}
