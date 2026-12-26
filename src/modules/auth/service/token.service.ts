import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  accessTokenClaimsSchema,
  type AccessTokenClaimsDto,
} from '../dto/access-token-claims.dto.js';
import {
  refreshTokenClaimsSchema,
  type RefreshTokenClaimsDto,
} from '../dto/refresh-token-claims.dto.js';
@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  getAccessTokenExpiresIn(): number {
    return this.config.getOrThrow<number>('JWT_ACCESS_EXPIRES_IN');
  }

  signAccessToken(userId: string): Promise<string> {
    const payload = {
      sub: userId,
      tokenUse: 'access',
    };
    return this.jwtService.signAsync(payload);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaimsDto> {
    const payload = await this.jwtService.verifyAsync(token);
    return accessTokenClaimsSchema.parse(payload);
  }

  signRefreshToken(userId: string): Promise<string> {
    const payload = {
      sub: userId,
      tokenUse: 'refresh',
    };

    return this.jwtService.signAsync(payload, {
      expiresIn: this.config.getOrThrow<number>('JWT_REFRESH_EXPIRES_IN'),
    });
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenClaimsDto> {
    const payload = await this.jwtService.verifyAsync(token);
    return refreshTokenClaimsSchema.parse(payload);
  }
}
