import { SessionRepo } from './repositories/session.repo.js';
import { RefreshTokenRepo } from './repositories/refresh-token.repo.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../common/filter/errors/error-code.js';
import { toUserResponse } from '../users/mappers/user-response.mapper.js';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { makeUser } from '../../../test/fixtures/user.js';
import { UserStatus } from '../users/enums/user.enum.js';
import { UserService } from '../users/services/user.service.js';
import { PasswordHashService } from '../users/services/password-hash.service.js';
import { AuthService } from './service/auth.service.js';
import { SessionService } from './service/session.service.js';
import { TokenService } from './service/token.service.js';

describe('AuthService', () => {
  const users = {
    findById: vi.fn<UserService['findById']>(),
    findByEmailWithPassword: vi.fn<UserService['findByEmailWithPassword']>(),
  };
  const passwords = { verify: vi.fn<PasswordHashService['verify']>() };
  const refreshTokens = { findByHash: vi.fn<RefreshTokenRepo['findByHash']>() };
  const tokens = {
    hashRefreshToken: vi.fn<TokenService['hashRefreshToken']>(),
    signAccessToken: vi.fn<TokenService['signAccessToken']>(),
    getAccessTokenExpiresIn: vi.fn<TokenService['getAccessTokenExpiresIn']>(),
  };
  const sessionRepo = {
    revokeById: vi.fn<SessionRepo['revokeById']>(),
    revokeByUserId: vi.fn<SessionRepo['revokeByUserId']>(),
  };
  const sessions = {
    createSession: vi.fn<SessionService['createSession']>(),
    rotateRefreshToken: vi.fn<SessionService['rotateRefreshToken']>(),
  };
  const sessionId = '550e8400-e29b-41d4-a716-446655440001';
  const expiresAt = new Date('2030-01-01T00:00:00Z');
  const dto = { email: 'user@example.com', password: ' Password123 ' };
  let service: AuthService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: users },
        { provide: PasswordHashService, useValue: passwords },
        { provide: TokenService, useValue: tokens },
        { provide: SessionService, useValue: sessions },
        { provide: RefreshTokenRepo, useValue: refreshTokens },
        { provide: SessionRepo, useValue: sessionRepo },
      ],
    }).compile();
    service = module.get(AuthService);
    users.findByEmailWithPassword.mockResolvedValue(makeUser());
    users.findById.mockResolvedValue(toUserResponse(makeUser()));
    sessions.rotateRefreshToken.mockResolvedValue({
      userId: makeUser().id,
      sessionId,
      refreshToken: 'rotated-refresh-token',
      expiresAt,
    });
    passwords.verify.mockResolvedValue(true);
    tokens.signAccessToken.mockResolvedValue('signed-access-token');
    tokens.getAccessTokenExpiresIn.mockReturnValue(900);
    sessions.createSession.mockResolvedValue({
      sessionId,
      refreshToken: 'raw-refresh-token',
      expiresAt,
    });
  });

  it('returns a signed token, its lifetime, and the public user after login', async () => {
    const result = await service.login(dto);
    expect(result).toEqual({
      response: {
        accessToken: 'signed-access-token',
        tokenType: 'Bearer',
        expiresIn: 900,
        user: await service.validateCredentials(dto),
      },
      refreshToken: 'raw-refresh-token',
      expiresAt,
    });
    expect(sessions.createSession).toHaveBeenCalledWith(
      result.response.user.id,
    );
    expect(tokens.signAccessToken).toHaveBeenCalledWith(
      result.response.user.id,
      sessionId,
    );
    expect(result.response.user).not.toHaveProperty('passwordHash');
  });

  it('does not sign an access token if session creation fails', async () => {
    const error = new Error('Cannot create session');
    sessions.createSession.mockRejectedValueOnce(error);
    await expect(service.login(dto)).rejects.toBe(error);
    expect(tokens.signAccessToken).not.toHaveBeenCalled();
  });

  it.each([UserStatus.ACTIVE, UserStatus.BANNED])(
    'does not issue a token when authentication fails for %s',
    async (status) => {
      users.findByEmailWithPassword.mockResolvedValue(makeUser({ status }));
      passwords.verify.mockResolvedValue(status === UserStatus.BANNED);
      await expect(service.login(dto)).rejects.toMatchObject({
        code: status === UserStatus.BANNED ? 'FORBIDDEN' : 'UNAUTHORIZED',
      });
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
      expect(sessions.createSession).not.toHaveBeenCalled();
    },
  );

  it('uses validated credentials, preserves password, and excludes private fields', async () => {
    const result = await service.validateCredentials(dto);
    expect(users.findByEmailWithPassword).toHaveBeenCalledWith(
      'user@example.com',
    );
    expect(passwords.verify).toHaveBeenCalledWith(dto.password, 'encoded-hash');
    expect(result.email).toBe('user@example.com');
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('googleSub');
  });

  it.each([null, makeUser({ passwordHash: null })])(
    'rejects absent users or accounts without a password',
    async (user) => {
      users.findByEmailWithPassword.mockResolvedValue(user);
      await expect(service.validateCredentials(dto)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        status: 401,
      });
      expect(passwords.verify).not.toHaveBeenCalled();
    },
  );

  it('rejects a wrong password before disclosing banned status', async () => {
    users.findByEmailWithPassword.mockResolvedValue(
      makeUser({ status: UserStatus.BANNED }),
    );
    passwords.verify.mockResolvedValue(false);
    await expect(service.validateCredentials(dto)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
    });
  });

  it('rejects a banned account after verifying credentials', async () => {
    users.findByEmailWithPassword.mockResolvedValue(
      makeUser({ status: UserStatus.BANNED }),
    );
    await expect(service.validateCredentials(dto)).rejects.toMatchObject({
      code: 'FORBIDDEN',
      status: 403,
    });
  });

  describe('refresh', () => {
    it('returns rotated tokens and signs the access token for the same session', async () => {
      await expect(service.refresh('old-refresh-token')).resolves.toEqual({
        response: {
          accessToken: 'signed-access-token',
          tokenType: 'Bearer',
          expiresIn: 900,
        },
        refreshToken: 'rotated-refresh-token',
        expiresAt,
      });
      expect(sessions.rotateRefreshToken).toHaveBeenCalledWith(
        'old-refresh-token',
      );
      expect(users.findById).toHaveBeenCalledWith(makeUser().id);
      expect(tokens.signAccessToken).toHaveBeenCalledWith(
        makeUser().id,
        sessionId,
      );
      expect(sessions.createSession).not.toHaveBeenCalled();
    });

    it('does not sign or look up users if rotation rejects the token', async () => {
      const error = new BusinessException(ErrorCode.UNAUTHORIZED);
      sessions.rotateRefreshToken.mockRejectedValueOnce(error);
      await expect(service.refresh('used-token')).rejects.toBe(error);
      expect(users.findById).not.toHaveBeenCalled();
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
    });

    it('rejects a banned user without signing an access token', async () => {
      users.findById.mockResolvedValueOnce(
        toUserResponse(makeUser({ status: UserStatus.BANNED })),
      );
      await expect(service.refresh('old-token')).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
    });

    it('maps a deleted account to unauthorized', async () => {
      users.findById.mockRejectedValueOnce(
        new BusinessException(ErrorCode.USER_NOT_FOUND),
      );
      await expect(service.refresh('old-token')).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
    });

    it('propagates lookup errors without issuing an access token', async () => {
      const error = new Error('Database unavailable');
      users.findById.mockRejectedValueOnce(error);
      await expect(service.refresh('old-token')).rejects.toBe(error);
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('revokes sessions for the requested user without issuing new tokens', async () => {
      const userId = makeUser().id;
      await expect(service.logout(userId)).resolves.toBeUndefined();
      expect(sessionRepo.revokeByUserId).toHaveBeenCalledExactlyOnceWith(
        userId,
      );
      expect(tokens.signAccessToken).not.toHaveBeenCalled();
      expect(sessions.createSession).not.toHaveBeenCalled();
    });

    it('propagates revocation failures instead of reporting a successful logout', async () => {
      const error = new Error('Revocation failed');
      sessionRepo.revokeByUserId.mockRejectedValueOnce(error);
      await expect(service.logout(makeUser().id)).rejects.toBe(error);
    });
  });

  describe('revokeByRefreshToken', () => {
    beforeEach(() => tokens.hashRefreshToken.mockReturnValue('hashed-token'));

    it('does nothing for an unknown token', async () => {
      refreshTokens.findByHash.mockResolvedValue(null);
      await expect(
        service.revokeByRefreshToken('unknown-token'),
      ).resolves.toBeUndefined();
      expect(tokens.hashRefreshToken).toHaveBeenCalledWith('unknown-token');
      expect(refreshTokens.findByHash).toHaveBeenCalledWith('hashed-token');
      expect(sessionRepo.revokeById).not.toHaveBeenCalled();
    });

    it.each([null, new Date('2029-01-01T00:00:00Z')])(
      'revokes the owning session even if the token was previously used: %s',
      async (usedAt) => {
        refreshTokens.findByHash.mockResolvedValue(
          Object.assign(new RefreshToken(), {
            sessionId,
            usedAt,
            expiresAt: new Date('2029-01-01T00:00:00Z'),
          }),
        );
        await expect(
          service.revokeByRefreshToken('raw-token'),
        ).resolves.toBeUndefined();
        expect(tokens.hashRefreshToken).toHaveBeenCalledWith('raw-token');
        expect(refreshTokens.findByHash).toHaveBeenCalledWith('hashed-token');
        expect(sessionRepo.revokeById).toHaveBeenCalledExactlyOnceWith(
          sessionId,
        );
      },
    );

    it('propagates lookup failures without revoking a session', async () => {
      const error = new Error('Lookup failed');
      refreshTokens.findByHash.mockRejectedValue(error);
      await expect(service.revokeByRefreshToken('raw-token')).rejects.toBe(
        error,
      );
      expect(sessionRepo.revokeById).not.toHaveBeenCalled();
    });

    it('waits for revocation and propagates persistence failures', async () => {
      const error = new Error('Revocation failed');
      refreshTokens.findByHash.mockResolvedValue(
        Object.assign(new RefreshToken(), { sessionId }),
      );
      sessionRepo.revokeById.mockRejectedValue(error);
      await expect(service.revokeByRefreshToken('raw-token')).rejects.toBe(
        error,
      );
    });
  });
});
