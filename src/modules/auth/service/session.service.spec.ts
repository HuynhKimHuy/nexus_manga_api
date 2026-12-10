import { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { UserSession } from '../entities/user-session.entity.js';
import type { RefreshTokenRepo } from '../repositories/refresh-token.repo.js';
import type { SessionRepo } from '../repositories/session.repo.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { RefreshToken } from '../entities/refresh-token.entity.js';
import type { TokenService } from './token.service.js';
import { SessionService } from './session.service.js';

describe('SessionService', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const sessionId = '550e8400-e29b-41d4-a716-446655440001';
  const manager = {} as EntityManager;

  function setup() {
    const sessionRepo = {
      findByIdForUpdate: vi
        .fn<SessionRepo['findByIdForUpdate']>()
        .mockResolvedValue(
          Object.assign(new UserSession(), {
            id: sessionId,
            userId,
            revokedAt: null,
            expiresAt: new Date('2030-01-01T01:00:00Z'),
          }),
        ),
      revokeById: vi.fn<SessionRepo['revokeById']>(),
      updateLastUsedAt: vi.fn<SessionRepo['updateLastUsedAt']>(),
      create: vi
        .fn<SessionRepo['create']>()
        .mockResolvedValue(Object.assign(new UserSession(), { id: sessionId })),
    };
    const refreshTokenRepo = {
      findByHash: vi.fn<RefreshTokenRepo['findByHash']>().mockResolvedValue(
        Object.assign(new RefreshToken(), {
          id: 'token-id',
          sessionId,
          usedAt: null,
          expiresAt: new Date('2030-01-01T01:00:00Z'),
        }),
      ),
      markAsUsed: vi.fn<RefreshTokenRepo['markAsUsed']>().mockResolvedValue({
        affected: 1,
        raw: [],
        generatedMaps: [],
      }),
      create: vi.fn<RefreshTokenRepo['create']>(),
    };
    const tokens = {
      generateRefreshToken: vi.fn(() => 'raw-refresh-token'),
      hashRefreshToken: vi.fn(() => 'a'.repeat(64)),
    };
    const transaction = vi.fn(
      (callback: (manager: EntityManager) => Promise<unknown>) =>
        callback(manager),
    );
    const service = new SessionService(
      sessionRepo as unknown as SessionRepo,
      refreshTokenRepo as unknown as RefreshTokenRepo,
      tokens as unknown as TokenService,
      new ConfigService({ JWT_REFRESH_EXPIRES_IN: 3600 }),
      { transaction } as unknown as DataSource,
    );
    return { service, sessionRepo, refreshTokenRepo, tokens, transaction };
  }

  afterEach(() => vi.restoreAllMocks());

  it('creates the session and token hash with the same expiry and transaction', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-01-01T00:00:00Z'));
    const { service, sessionRepo, refreshTokenRepo, tokens, transaction } =
      setup();
    const expiresAt = new Date('2030-01-01T01:00:00Z');

    await expect(service.createSession(userId)).resolves.toEqual({
      sessionId,
      refreshToken: 'raw-refresh-token',
      expiresAt,
    });
    expect(transaction).toHaveBeenCalledOnce();
    expect(tokens.hashRefreshToken).toHaveBeenCalledWith('raw-refresh-token');
    expect(sessionRepo.create).toHaveBeenCalledWith(
      { userId, expiresAt },
      manager,
    );
    expect(refreshTokenRepo.create).toHaveBeenCalledWith(
      { sessionId, tokenHash: 'a'.repeat(64), expiresAt },
      manager,
    );
  });

  it('propagates token persistence errors out of the transaction', async () => {
    const { service, refreshTokenRepo } = setup();
    const error = new Error('Cannot save refresh token');
    refreshTokenRepo.create.mockRejectedValue(error);

    await expect(service.createSession(userId)).rejects.toBe(error);
  });

  it('does not persist a token when session creation fails', async () => {
    const { service, sessionRepo, refreshTokenRepo } = setup();
    const error = new Error('Cannot save session');
    sessionRepo.create.mockRejectedValue(error);

    await expect(service.createSession(userId)).rejects.toBe(error);
    expect(refreshTokenRepo.create).not.toHaveBeenCalled();
  });

  describe('rotateRefreshToken', () => {
    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-01-01T00:00:00Z'));
    });

    async function expectUnauthorized(promise: Promise<unknown>) {
      await expect(promise).rejects.toMatchObject({
        code: ErrorCode.UNAUTHORIZED,
      });
    }

    it('consumes the old token before persisting its replacement in the same transaction', async () => {
      const { service, sessionRepo, refreshTokenRepo, tokens } = setup();
      tokens.hashRefreshToken
        .mockReturnValueOnce('old-hash')
        .mockReturnValue('new-hash');
      await expect(service.rotateRefreshToken('old-token')).resolves.toEqual({
        userId,
        sessionId,
        refreshToken: 'raw-refresh-token',
        expiresAt: new Date('2030-01-01T01:00:00Z'),
      });
      expect(sessionRepo.findByIdForUpdate).toHaveBeenCalledWith(
        sessionId,
        manager,
      );
      expect(refreshTokenRepo.findByHash).toHaveBeenNthCalledWith(
        2,
        'old-hash',
        manager,
      );
      expect(refreshTokenRepo.markAsUsed).toHaveBeenCalledWith(
        'token-id',
        manager,
      );
      expect(refreshTokenRepo.create).toHaveBeenCalledWith(
        {
          sessionId,
          tokenHash: 'new-hash',
          expiresAt: new Date('2030-01-01T01:00:00Z'),
        },
        manager,
      );
      expect(
        refreshTokenRepo.markAsUsed.mock.invocationCallOrder[0],
      ).toBeLessThan(refreshTokenRepo.create.mock.invocationCallOrder[0]);
      expect(sessionRepo.updateLastUsedAt).toHaveBeenCalledWith(
        sessionId,
        manager,
      );
    });

    it('rejects an unknown token without locking a session', async () => {
      const { service, sessionRepo, refreshTokenRepo } = setup();
      refreshTokenRepo.findByHash.mockResolvedValue(null);
      await expectUnauthorized(service.rotateRefreshToken('unknown'));
      expect(sessionRepo.findByIdForUpdate).not.toHaveBeenCalled();
      expect(refreshTokenRepo.create).not.toHaveBeenCalled();
    });

    it.each(['missing', 'revoked', 'expired'])(
      'rejects a %s session',
      async (state) => {
        const { service, sessionRepo, refreshTokenRepo } = setup();
        sessionRepo.findByIdForUpdate.mockResolvedValue(
          state === 'missing'
            ? null
            : Object.assign(new UserSession(), {
                id: sessionId,
                userId,
                revokedAt: state === 'revoked' ? new Date() : null,
                expiresAt: new Date(
                  state === 'expired'
                    ? '2030-01-01T00:00:00Z'
                    : '2030-01-01T01:00:00Z',
                ),
              }),
        );
        await expectUnauthorized(service.rotateRefreshToken('old-token'));
        expect(refreshTokenRepo.markAsUsed).not.toHaveBeenCalled();
        expect(refreshTokenRepo.create).not.toHaveBeenCalled();
      },
    );

    it('rejects a token at its expiry boundary', async () => {
      const { service, refreshTokenRepo } = setup();
      refreshTokenRepo.findByHash.mockResolvedValue(
        Object.assign(new RefreshToken(), {
          id: 'token-id',
          sessionId,
          usedAt: null,
          expiresAt: new Date('2030-01-01T00:00:00Z'),
        }),
      );
      await expectUnauthorized(service.rotateRefreshToken('old-token'));
      expect(refreshTokenRepo.markAsUsed).not.toHaveBeenCalled();
    });

    it('commits revocation when the token was consumed while waiting for the lock', async () => {
      const { service, sessionRepo, refreshTokenRepo, transaction } = setup();
      const token = await refreshTokenRepo.findByHash('old-hash');
      refreshTokenRepo.findByHash.mockClear();
      refreshTokenRepo.findByHash
        .mockResolvedValueOnce(token)
        .mockResolvedValueOnce(
          Object.assign(new RefreshToken(), token, { usedAt: new Date() }),
        );
      await expectUnauthorized(service.rotateRefreshToken('old-token'));
      expect(sessionRepo.revokeById).toHaveBeenCalledWith(sessionId, manager);
      await expect(transaction.mock.results[0].value).resolves.toBeNull();
      expect(refreshTokenRepo.create).not.toHaveBeenCalled();
    });

    it('revokes the session if the token cannot be claimed', async () => {
      const { service, sessionRepo, refreshTokenRepo } = setup();
      refreshTokenRepo.markAsUsed.mockResolvedValue({
        affected: 0,
        raw: [],
        generatedMaps: [],
      });
      await expectUnauthorized(service.rotateRefreshToken('old-token'));
      expect(sessionRepo.revokeById).toHaveBeenCalledWith(sessionId, manager);
      expect(refreshTokenRepo.create).not.toHaveBeenCalled();
    });

    it('propagates persistence errors so the transaction can roll back consumption', async () => {
      const { service, sessionRepo, refreshTokenRepo, transaction } = setup();
      const error = new Error('Cannot save replacement');
      refreshTokenRepo.create.mockRejectedValue(error);
      await expect(service.rotateRefreshToken('old-token')).rejects.toBe(error);
      await expect(transaction.mock.results[0].value).rejects.toBe(error);
      expect(error).not.toBeInstanceOf(BusinessException);
      expect(sessionRepo.updateLastUsedAt).not.toHaveBeenCalled();
    });
  });
});
