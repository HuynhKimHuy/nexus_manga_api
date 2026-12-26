import { DataSource } from 'typeorm';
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
import { TokenService } from './service/token.service.js';

describe('AuthService', () => {
  const users = {
    findById: vi.fn<UserService['findById']>(),
    findByEmailWithPassword: vi.fn<UserService['findByEmailWithPassword']>(),
  };
  const passwords = { verify: vi.fn<PasswordHashService['verify']>() };
  const tokens = {
    signAccessToken: vi.fn<TokenService['signAccessToken']>(),
    signRefreshToken: vi.fn<TokenService['signRefreshToken']>(),
    verifyRefreshToken: vi.fn<TokenService['verifyRefreshToken']>(),
    getAccessTokenExpiresIn: vi.fn<TokenService['getAccessTokenExpiresIn']>(),
  };
  const database = {
    query: vi.fn(),
    transaction: vi.fn(),
    getRepository: vi.fn(),
  };
  const expiresAt = new Date('2030-01-01T00:00:00Z');
  const dto = { email: 'user@example.com', password: ' Password123 ' };
  let service: AuthService;

  afterEach(() => {
    for (const call of Object.values(database))
      expect(call).not.toHaveBeenCalled();
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DataSource, useValue: database },
        { provide: UserService, useValue: users },
        { provide: PasswordHashService, useValue: passwords },
        { provide: TokenService, useValue: tokens },
      ],
    }).compile();
    service = module.get(AuthService);
    users.findByEmailWithPassword.mockResolvedValue(makeUser());
    users.findById.mockResolvedValue(toUserResponse(makeUser()));
    passwords.verify.mockResolvedValue(true);
    tokens.signAccessToken.mockResolvedValue('signed-access-token');
    tokens.signRefreshToken.mockResolvedValue('raw-refresh-token');
    tokens.verifyRefreshToken.mockResolvedValue({
      sub: makeUser().id,
      tokenUse: 'refresh',
      iat: expiresAt.getTime() / 1000 - 3600,
      exp: expiresAt.getTime() / 1000,
    });
    tokens.getAccessTokenExpiresIn.mockReturnValue(900);
  });

  it('returns a signed token, its lifetime, and the public user after login', async () => {
    const result = await service.login(dto);
    expect(result).toEqual({
      response: {
        accessToken: 'signed-access-token',
        tokenType: 'Bearer',
        expiresIn: 900,
        user: toUserResponse(makeUser()),
      },
      refreshToken: 'raw-refresh-token',
      expiresAt,
    });
    expect(users.findByEmailWithPassword).toHaveBeenCalledExactlyOnceWith(
      dto.email,
    );
    expect(passwords.verify).toHaveBeenCalledExactlyOnceWith(
      dto.password,
      'encoded-hash',
    );
    expect(tokens.signAccessToken).toHaveBeenCalledExactlyOnceWith(
      result.response.user.id,
    );
    expect(tokens.signRefreshToken).toHaveBeenCalledExactlyOnceWith(
      result.response.user.id,
    );
    expect(tokens.verifyRefreshToken).toHaveBeenCalledExactlyOnceWith(
      'raw-refresh-token',
    );
    expect(result.response.user).not.toHaveProperty('passwordHash');
  });

  it('does not issue a refresh token if access token signing fails', async () => {
    const error = new Error('Cannot sign access token');
    tokens.signAccessToken.mockRejectedValueOnce(error);
    await expect(service.login(dto)).rejects.toBe(error);
    expect(tokens.signRefreshToken).not.toHaveBeenCalled();
    expect(tokens.verifyRefreshToken).not.toHaveBeenCalled();
  });

  it('does not verify a refresh token if signing it fails', async () => {
    const error = new Error('Cannot sign refresh token');
    tokens.signRefreshToken.mockRejectedValueOnce(error);

    await expect(service.login(dto)).rejects.toBe(error);
    expect(tokens.verifyRefreshToken).not.toHaveBeenCalled();
  });

  it('does not return a login response if refresh token verification fails', async () => {
    const error = new Error('Cannot verify refresh token');
    tokens.verifyRefreshToken.mockRejectedValueOnce(error);

    await expect(service.login(dto)).rejects.toBe(error);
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
      expect(tokens.signRefreshToken).not.toHaveBeenCalled();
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
    it('issues a access token and preserves refresh token expiry', async () => {
      await expect(service.refresh('old-refresh-token')).resolves.toEqual({
        response: {
          accessToken: 'signed-access-token',
          tokenType: 'Bearer',
          expiresIn: 900,
        },
        refreshToken: 'old-refresh-token',
        expiresAt,
      });
      expect(tokens.verifyRefreshToken).toHaveBeenCalledExactlyOnceWith(
        'old-refresh-token',
      );
      expect(users.findById).toHaveBeenCalledWith(makeUser().id);
      expect(tokens.signAccessToken).toHaveBeenCalledExactlyOnceWith(
        makeUser().id,
      );
      expect(tokens.signRefreshToken).not.toHaveBeenCalled();
    });

    it.each([
      new BusinessException(ErrorCode.UNAUTHORIZED),
      new Error('invalid signature'),
      new Error('jwt expired'),
      new Error('invalid refresh claims'),
    ])(
      'maps refresh verification failures to unauthorized: %s',
      async (error) => {
        tokens.verifyRefreshToken.mockRejectedValueOnce(error);
        await expect(service.refresh('invalid-token')).rejects.toMatchObject({
          code: ErrorCode.UNAUTHORIZED,
          status: 401,
        });
        expect(users.findById).not.toHaveBeenCalled();
        expect(tokens.signAccessToken).not.toHaveBeenCalled();
      },
    );

    it('propagates signing failures after valid refresh verification', async () => {
      const error = new Error('Signing unavailable');
      tokens.signAccessToken.mockRejectedValueOnce(error);

      await expect(service.refresh('valid-token')).rejects.toBe(error);
      expect(users.findById).toHaveBeenCalledExactlyOnceWith(makeUser().id);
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
});
