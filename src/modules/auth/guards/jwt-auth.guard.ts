import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { accessTokenClaimsSchema } from '../dto/access-token-claims.dto.js';
import { SessionRepo } from '../repositories/session.repo.js';
import { TokenService } from '../service/token.service.js';
import type { AuthenticatedRequest } from '../types/authenticated-request.type.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly sessions: SessionRepo,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const match = /^Bearer ([^\s]+)$/i.exec(
      request.headers.authorization ?? '',
    );

    if (!match) throw new BusinessException(ErrorCode.UNAUTHORIZED);

    // Only credential errors become 401; database failures must propagate.
    const payload: unknown = await this.tokens
      .verifyAccessToken(match[1])
      .catch(() => {
        throw new BusinessException(ErrorCode.UNAUTHORIZED);
      });
    const claims = accessTokenClaimsSchema.safeParse(payload);
    if (!claims.success) throw new BusinessException(ErrorCode.UNAUTHORIZED);

    const session = await this.sessions.findById(claims.data.sid);
    if (
      !session ||
      session.userId !== claims.data.sub ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw new BusinessException(ErrorCode.UNAUTHORIZED);
    }
    request.user = claims.data;
    return true;
  }
}
