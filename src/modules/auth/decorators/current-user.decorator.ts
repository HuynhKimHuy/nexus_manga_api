import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import type { AccessTokenClaimsDto } from '../dto/access-token-claims.dto.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AccessTokenClaimsDto => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new BusinessException(ErrorCode.UNAUTHORIZED);
    return user;
  },
);
