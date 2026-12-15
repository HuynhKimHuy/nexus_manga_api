import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { UserRole, UserStatus } from '../../users/enums/user.enum.js';
import { UserService } from '../../users/services/user.service.js';
import {
  AUTHORIZATION_POLICY,
  type AuthorizationPolicy,
} from '../decorators/authorization.decorator.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authentication: JwtAuthGuard,
    private readonly users: UserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policy = this.reflector.getAllAndOverride<AuthorizationPolicy>(
      AUTHORIZATION_POLICY,
      [context.getHandler(), context.getClass()],
    );
    if (!policy) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    request.canReadDrafts = false;
    if (policy === 'chapter-reader' && !request.headers.authorization)
      return true;
    await this.authentication.canActivate(context);
    const claims = request.user;
    if (!claims) throw new BusinessException(ErrorCode.UNAUTHORIZED);

    // Read current permissions so bans and demotions apply to existing tokens.
    const user = await this.users
      .findById(claims.sub)
      .catch((error: unknown) => {
        if (
          error instanceof BusinessException &&
          error.code === ErrorCode.USER_NOT_FOUND
        ) {
          throw new BusinessException(ErrorCode.UNAUTHORIZED);
        }
        throw error;
      });
    if (user.status !== UserStatus.ACTIVE)
      throw new BusinessException(ErrorCode.FORBIDDEN);
    if (policy === 'chapter-reader') {
      request.canReadDrafts = user.role === UserRole.ADMIN;
      return true;
    }
    if (policy === 'admin' && user.role !== UserRole.ADMIN)
      throw new BusinessException(ErrorCode.FORBIDDEN);
    const profileId = request.params.id;
    if (
      policy === 'account-reader' &&
      user.role !== UserRole.ADMIN &&
      (typeof profileId !== 'string' ||
        profileId.toLowerCase() !== claims.sub.toLowerCase())
    ) {
      throw new BusinessException(ErrorCode.FORBIDDEN);
    }
    if (
      policy === 'profile-owner' &&
      (typeof profileId !== 'string' ||
        profileId.toLowerCase() !== claims.sub.toLowerCase())
    ) {
      throw new BusinessException(ErrorCode.FORBIDDEN);
    }
    return true;
  }
}
