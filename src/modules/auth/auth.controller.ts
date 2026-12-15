import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../common/filter/errors/error-code.js';
import {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
} from './constants/refresh-cookie.constant.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import {
  ApiAuthControllerDocs,
  ApiLoginDocs,
  ApiLogoutDocs,
  ApiRevokeRefreshTokenDocs,
  ApiRefreshDocs,
} from './docs/auth.swagger.js';
import type { AccessTokenClaimsDto } from './dto/access-token-claims.dto.js';
import type { AccessTokenResponse } from './dto/access-token-response.dto.js';
import { loginSchema, type LoginDto } from './dto/login.dto.js';
import type { LoginResponse } from './dto/login-response.dto.js';
import { logoutSchema, type LogoutDto } from './dto/logout.dto.js';
import {
  cookieAuthBodySchema,
  refreshTokenCookieSchema,
  type CookieAuthBodyDto,
} from './dto/refresh.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { LimitAuthAttempts } from './guards/auth-attempt.guard.js';
import { AuthService } from './service/auth.service.js';

@Controller('auth')
@ApiAuthControllerDocs()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @LimitAuthAttempts('login')
  @HttpCode(HttpStatus.OK)
  @ApiLoginDocs()
  async login(
    @Body({ schema: loginSchema }) dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.login(dto);
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
      ...getRefreshCookieOptions(),
      expires: result.expiresAt,
    });
    return result.response;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiRefreshDocs()
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body({ schema: cookieAuthBodySchema }) _body: CookieAuthBodyDto,
  ): Promise<AccessTokenResponse> {
    try {
      const token = this.readRefreshToken(req);
      if (!token) throw new BusinessException(ErrorCode.UNAUTHORIZED);
      const result = await this.authService.refresh(token);
      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, {
        ...getRefreshCookieOptions(),
        expires: result.expiresAt,
      });
      return result.response;
    } catch (error) {
      if (
        error instanceof BusinessException &&
        (error.code === ErrorCode.UNAUTHORIZED ||
          error.code === ErrorCode.FORBIDDEN)
      ) {
        res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiLogoutDocs()
  async logout(
    @CurrentUser() user: AccessTokenClaimsDto,
    @Res({ passthrough: true }) res: Response,
    @Body({ schema: logoutSchema }) _body: LogoutDto,
  ): Promise<void> {
    await this.authService.logout(user.sub);
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
  }

  @Post('revoke-refresh-token')
  @HttpCode(HttpStatus.OK)
  @ApiRevokeRefreshTokenDocs()
  async revokeRefreshToken(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body({ schema: cookieAuthBodySchema }) _body: CookieAuthBodyDto,
  ): Promise<void> {
    const token = this.readRefreshToken(req);
    if (token) await this.authService.revokeByRefreshToken(token);
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
  }

  private readRefreshToken(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = cookies?.[REFRESH_COOKIE_NAME];
    if (rawToken === undefined) return undefined;
    const parsed = refreshTokenCookieSchema.safeParse(rawToken);
    if (!parsed.success) throw new BusinessException(ErrorCode.UNAUTHORIZED);
    return parsed.data;
  }
}
