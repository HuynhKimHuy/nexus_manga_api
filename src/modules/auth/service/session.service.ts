import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { RefreshTokenRepo } from '../repositories/refresh-token.repo.js';
import { SessionRepo } from '../repositories/session.repo.js';
import type {
  CreateSessionResult,
  RotateRefreshTokenResult,
} from '../types/session.type.js';
import { TokenService } from './token.service.js';

@Injectable()
export class SessionService {
  constructor(
    private readonly sessionRepo: SessionRepo,
    private readonly refreshTokenRepo: RefreshTokenRepo,
    private readonly tokenService: TokenService,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  async createSession(userId: string): Promise<CreateSessionResult> {
    const expiresIn = this.config.getOrThrow<number>('JWT_REFRESH_EXPIRES_IN');
    const expiresAt = new Date(Date.now() + expiresIn * 1000);
    const refreshToken = this.tokenService.generateRefreshToken();
    const tokenHash = this.tokenService.hashRefreshToken(refreshToken);

    return this.dataSource.transaction(async (manager: EntityManager) => {
      const session = await this.sessionRepo.create(
        { userId, expiresAt },
        manager,
      );
      await this.refreshTokenRepo.create(
        { sessionId: session.id, tokenHash, expiresAt },
        manager,
      );

      return { sessionId: session.id, refreshToken, expiresAt };
    });
  }

  async rotateRefreshToken(
    rawToken: string,
  ): Promise<RotateRefreshTokenResult> {
    const tokenHash = this.tokenService.hashRefreshToken(rawToken);
    const result = await this.dataSource.transaction(async (manager) => {
      //find Token with
      const token = await this.refreshTokenRepo.findByHash(tokenHash, manager);
      if (!token) return null;

      const session = await this.sessionRepo.findByIdForUpdate(
        token.sessionId,
        manager,
      );
      const now = Date.now();
      if (!session || session.revokedAt || session.expiresAt.getTime() <= now) {
        return null;
      }

      const currentToken = await this.refreshTokenRepo.findByHash(
        tokenHash,
        manager,
      );
      if (!currentToken) return null;
      if (currentToken.usedAt) {
        await this.sessionRepo.revokeById(session.id, manager);
        return null;
      }
      if (currentToken.expiresAt.getTime() <= now) return null;

      const claimed = await this.refreshTokenRepo.markAsUsed(
        currentToken.id,
        manager,
      );
      if (claimed.affected !== 1) {
        await this.sessionRepo.revokeById(session.id, manager);
        return null;
      }

      const refreshToken = this.tokenService.generateRefreshToken();
      await this.refreshTokenRepo.create(
        {
          sessionId: session.id,
          tokenHash: this.tokenService.hashRefreshToken(refreshToken),
          expiresAt: session.expiresAt,
        },
        manager,
      );
      await this.sessionRepo.updateLastUsedAt(session.id, manager);

      return {
        userId: session.userId,
        sessionId: session.id,
        refreshToken,
        expiresAt: session.expiresAt,
      };
    });

    // Throw after commit so replay detection does not roll back revocation.
    if (!result) throw new BusinessException(ErrorCode.UNAUTHORIZED);
    return result;
  }
}
