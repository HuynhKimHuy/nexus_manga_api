import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { makeUser } from '../../../test/fixtures/user.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../common/filter/errors/error-code.js';
import { GobalExeptionfilter } from '../../common/filter/gobal.exeption.js';
import { setupApp } from '../../config/app.config.js';
import { toUserResponse } from '../users/mappers/user-response.mapper.js';
import {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
} from './constants/refresh-cookie.constant.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './service/auth.service.js';
import { SessionRepo } from './repositories/session.repo.js';
import { TokenService } from './service/token.service.js';
import { UserSession } from './entities/user-session.entity.js';
import { loginResponseSchema } from './dto/login-response.dto.js';
import { accessTokenResponseSchema } from './dto/access-token-response.dto.js';
import type { LoginResult } from './types/login.type.js';
import type { RefreshResult } from './types/refresh.type.js';

function expectCookie(headers: unknown, token: string, expiresAt: Date) {
  expect(headers).toEqual([
    expect.stringContaining(`${REFRESH_COOKIE_NAME}=${token};`),
  ]);
  const cookie = (headers as string[])[0];
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).toContain('Path=/api/v1/auth');
  expect(cookie).toContain(`Expires=${expiresAt.toUTCString()}`);
  expect(cookie.includes('; Secure')).toBe(getRefreshCookieOptions().secure);
  expect(cookie).not.toContain('Domain=');
}

function expectClearedCookie(headers: unknown) {
  expect(headers).toEqual([
    expect.stringContaining(`${REFRESH_COOKIE_NAME}=;`),
  ]);
  const cookie = (headers as string[])[0];
  expect(cookie).toContain('Path=/api/v1/auth');
  expect(cookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie.includes('; Secure')).toBe(getRefreshCookieOptions().secure);
}

describe('AuthController HTTP cookies', () => {
  const auth = {
    login: vi.fn<AuthService['login']>(),
    refresh: vi.fn<AuthService['refresh']>(),
    logout: vi.fn<AuthService['logout']>(),
    revokeByRefreshToken: vi.fn<AuthService['revokeByRefreshToken']>(),
  };
  const jwt = new JwtService({
    secret: 'test-access-secret',
    signOptions: { expiresIn: 900 },
  });
  const tokens = new TokenService(jwt, new ConfigService());
  const sessions = { findById: vi.fn<SessionRepo['findById']>() };
  const userId = makeUser().id;
  const sessionId = '550e8400-e29b-41d4-a716-446655440001';
  const password = ' Password123 ';
  const response: LoginResult = {
    response: {
      accessToken: 'signed-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
      user: toUserResponse(makeUser()),
    },
    refreshToken: 'raw-refresh-token',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  };
  const refreshed: RefreshResult = {
    response: {
      accessToken: 'new-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
    refreshToken: 'rotated-refresh-token',
    expiresAt: response.expiresAt,
  };
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: TokenService, useValue: tokens },
        { provide: SessionRepo, useValue: sessions },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    setupApp(app);
    app.useGlobalFilters(new GobalExeptionfilter());
    await app.init();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    auth.login.mockResolvedValue(response);
    auth.refresh.mockResolvedValue(refreshed);
    sessions.findById.mockResolvedValue(
      Object.assign(new UserSession(), {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3600000),
      }),
    );
  });

  afterAll(async () => app.close());
  afterEach(() => vi.unstubAllEnvs());

  it('validates login, sets the refresh cookie and returns only the public login response', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ' USER@EXAMPLE.COM ', password })
      .expect(200);
    expect(auth.login).toHaveBeenCalledWith({
      email: 'user@example.com',
      password,
    });
    expect(result.body).toMatchObject({
      success: true,
      data: response.response,
    });
    expect(loginResponseSchema.safeParse(result.body.data).success).toBe(true);
    expect(JSON.stringify(result.body)).not.toContain('raw-refresh-token');
    expect(result.body.data).not.toHaveProperty('refreshToken');
    expect(result.body.data).not.toHaveProperty('expiresAt');
    expect(result.body.data.user).not.toHaveProperty('passwordHash');
    expectCookie(
      result.headers['set-cookie'],
      response.refreshToken,
      response.expiresAt,
    );
  });

  it('sets Secure cookies in production and clears them with matching attributes', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password })
      .expect(200);
    expect(login.headers['set-cookie'][0]).toContain('; Secure');
    expectCookie(
      login.headers['set-cookie'],
      response.refreshToken,
      response.expiresAt,
    );
    const revoked = await request(app.getHttpServer())
      .post('/api/v1/auth/revoke-refresh-token')
      .expect(200);
    expectClearedCookie(revoked.headers['set-cookie']);
  });

  it('lets a browser-style cookie jar carry rotations and remove the cookie on revocation', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password })
      .expect(200);
    await client.post('/api/v1/auth/refresh').expect(200);
    expect(auth.refresh).toHaveBeenCalledWith('raw-refresh-token');
    await client.post('/api/v1/auth/revoke-refresh-token').expect(200);
    expect(auth.revokeByRefreshToken).toHaveBeenCalledWith(
      'rotated-refresh-token',
    );
    auth.refresh.mockClear();
    await client.post('/api/v1/auth/refresh').expect(401);
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { email: 'invalid', password },
    { email: 'user@example.com', password: '' },
    { email: 'user@example.com', password: 'x'.repeat(129) },
    { email: 'user@example.com', password, role: 'ADMIN' },
  ])('rejects invalid login before calling the service: %j', async (body) => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send(body)
      .expect(400);
    expect(result.body.error.code).toBe('VALIDATION_FAILED');
    expect(auth.login).not.toHaveBeenCalled();
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    [ErrorCode.UNAUTHORIZED, 401],
    [ErrorCode.FORBIDDEN, 403],
  ] as const)(
    'does not issue a cookie when login returns %s',
    async (code, status) => {
      auth.login.mockRejectedValueOnce(new BusinessException(code));
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'user@example.com', password })
        .expect(status);
      expect(result.body.error.code).toBe(code);
      expect(result.headers['set-cookie']).toBeUndefined();
    },
  );

  it('rotates the token from the cookie and returns only an access token response', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=old-refresh-token`)
      .expect(200);
    expect(auth.refresh).toHaveBeenCalledWith('old-refresh-token');
    expect(result.body.data).toEqual(refreshed.response);
    expect(accessTokenResponseSchema.safeParse(result.body.data).success).toBe(
      true,
    );
    expect(JSON.stringify(result.body)).not.toContain('rotated-refresh-token');
    expectCookie(
      result.headers['set-cookie'],
      refreshed.refreshToken,
      refreshed.expiresAt,
    );
  });

  it('uses the replacement cookie for the next refresh', async () => {
    const server = app.getHttpServer();
    const login = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password })
      .expect(200);
    const firstCookie = (
      login.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    const first = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(200);
    const nextCookie = (
      first.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', nextCookie)
      .expect(200);
    expect(auth.refresh).toHaveBeenNthCalledWith(1, 'raw-refresh-token');
    expect(auth.refresh).toHaveBeenNthCalledWith(2, 'rotated-refresh-token');
  });

  it.each([
    undefined,
    'refreshToken=',
    'refreshToken=invalid%20token',
    'refreshToken=j%3A%7B%22token%22%3A%22value%22%7D',
  ])('rejects a missing or malformed cookie: %s', async (cookie) => {
    const operation = request(app.getHttpServer()).post('/api/v1/auth/refresh');
    if (cookie) operation.set('Cookie', cookie);
    const result = await operation.expect(401);
    expect(result.body.error.code).toBe('UNAUTHORIZED');
    expect(auth.refresh).not.toHaveBeenCalled();
    expectClearedCookie(result.headers['set-cookie']);
  });

  it.each(['/api/v1/auth/refresh', '/api/v1/auth/revoke-refresh-token'])(
    'rejects refresh tokens passed in the body at %s',
    async (path) => {
      const result = await request(app.getHttpServer())
        .post(path)
        .set('Cookie', 'refreshToken=cookie-token')
        .send({ refreshToken: 'body-token' })
        .expect(400);
      expect(result.body.error.code).toBe('VALIDATION_FAILED');
      expect(auth.refresh).not.toHaveBeenCalled();
      expect(auth.revokeByRefreshToken).not.toHaveBeenCalled();
    },
  );

  it.each([
    [ErrorCode.UNAUTHORIZED, 401],
    [ErrorCode.FORBIDDEN, 403],
  ] as const)(
    'clears rejected cookies when refresh returns %s',
    async (code, status) => {
      auth.refresh.mockRejectedValueOnce(new BusinessException(code));
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', 'refreshToken=old-token')
        .expect(status);
      expect(result.body).toMatchObject({
        success: false,
        data: null,
        error: { code },
      });
      expectClearedCookie(result.headers['set-cookie']);
    },
  );

  it('preserves the cookie on transient refresh errors', async () => {
    auth.refresh.mockRejectedValueOnce(new Error('Database unavailable'));
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', 'refreshToken=old-token')
      .expect(500);
    expect(result.headers['set-cookie']).toBeUndefined();
  });
  describe('logout', () => {
    it('uses the verified token identity, checks the session and returns a null payload', async () => {
      const accessToken = await tokens.signAccessToken(userId, sessionId);
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(sessions.findById).toHaveBeenCalledWith(sessionId);
      expect(auth.logout).toHaveBeenCalledExactlyOnceWith(userId);
      expect(result.body).toMatchObject({
        success: true,
        statusCode: 200,
        data: null,
        error: null,
      });
      expectClearedCookie(result.headers['set-cookie']);
    });

    it.each([
      undefined,
      'Basic credentials',
      'Bearer',
      'Bearer invalid-token',
      'Bearer token extra',
    ])('rejects missing or invalid credentials: %s', async (authorization) => {
      const operation = request(app.getHttpServer()).post(
        '/api/v1/auth/logout',
      );
      if (authorization) operation.set('Authorization', authorization);
      const result = await operation.expect(401);
      expect(result.body.error.code).toBe('UNAUTHORIZED');
      expect(auth.logout).not.toHaveBeenCalled();
      expect(sessions.findById).not.toHaveBeenCalled();
    });

    it.each([
      'expired',
      'wrong-secret',
      'missing-session-claim',
      'invalid-session-id',
    ])('rejects an %s JWT before querying sessions', async (state) => {
      const signer =
        state === 'wrong-secret'
          ? new JwtService({ secret: 'different-secret' })
          : jwt;
      const claims =
        state === 'missing-session-claim'
          ? { sub: userId }
          : {
              sub: userId,
              sid: state === 'invalid-session-id' ? 'invalid' : sessionId,
            };
      const token = await signer.signAsync(claims, {
        expiresIn: state === 'expired' ? -1 : 900,
      });
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      expect(auth.logout).not.toHaveBeenCalled();
      expect(sessions.findById).not.toHaveBeenCalled();
    });

    it.each(['missing', 'revoked', 'expired', 'different-user'])(
      'rejects a %s session',
      async (state) => {
        sessions.findById.mockResolvedValue(
          state === 'missing'
            ? null
            : Object.assign(new UserSession(), {
                id: sessionId,
                userId:
                  state === 'different-user'
                    ? '550e8400-e29b-41d4-a716-446655440099'
                    : userId,
                revokedAt: state === 'revoked' ? new Date() : null,
                expiresAt: new Date(
                  Date.now() + (state === 'expired' ? -1000 : 3600000),
                ),
              }),
        );
        const token = await tokens.signAccessToken(userId, sessionId);
        await request(app.getHttpServer())
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${token}`)
          .expect(401);
        expect(auth.logout).not.toHaveBeenCalled();
      },
    );

    it('rejects user IDs supplied in the request body', async () => {
      const token = await tokens.signAccessToken(userId, sessionId);
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .send({ userId: 'someone-else' })
        .expect(400);
      expect(auth.logout).not.toHaveBeenCalled();
    });

    it('preserves database failures as server errors', async () => {
      sessions.findById.mockRejectedValueOnce(
        new Error('private database details'),
      );
      const token = await tokens.signAccessToken(userId, sessionId);
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(500);
      expect(result.body.error.code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(result.body)).not.toContain('private');
      expect(auth.logout).not.toHaveBeenCalled();
    });
  });

  describe('revoke-refresh-token', () => {
    it('revokes the session from the cookie and clears the same cookie path', async () => {
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/revoke-refresh-token')
        .set('Cookie', 'refreshToken=raw-refresh-token')
        .expect(200);
      expect(auth.revokeByRefreshToken).toHaveBeenCalledWith(
        'raw-refresh-token',
      );
      expect(result.body).toMatchObject({
        success: true,
        data: null,
        error: null,
      });
      expectClearedCookie(result.headers['set-cookie']);
    });

    it('succeeds without an existing cookie', async () => {
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/revoke-refresh-token')
        .expect(200);
      expect(auth.revokeByRefreshToken).not.toHaveBeenCalled();
      expectClearedCookie(result.headers['set-cookie']);
    });

    it('does not report success or clear the cookie if revocation fails', async () => {
      auth.revokeByRefreshToken.mockRejectedValueOnce(
        new Error('Database failed'),
      );
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/revoke-refresh-token')
        .set('Cookie', 'refreshToken=raw-token')
        .expect(500);
      expect(result.body.error.code).toBe('INTERNAL_ERROR');
      expect(result.headers['set-cookie']).toBeUndefined();
    });
  });

  it('does not clear the local cookie if logout fails', async () => {
    auth.logout.mockRejectedValueOnce(new Error('Database failed'));
    const token = await tokens.signAccessToken(userId, sessionId);
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(500);
    expect(result.headers['set-cookie']).toBeUndefined();
  });

  it('documents public token responses, cookie authentication and logout', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Auth')
        .setVersion('1')
        .addBearerAuth()
        .addCookieAuth(REFRESH_COOKIE_NAME)
        .build(),
    );
    const login = doc.paths['/api/v1/auth/login']?.post;
    expect(login?.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: {
            required: ['email', 'password'],
            additionalProperties: false,
          },
        },
      },
    });
    expect(login?.responses['200']).toMatchObject({
      headers: { 'Set-Cookie': expect.any(Object) },
      content: {
        'application/json': {
          schema: {
            properties: {
              data: {
                required: ['accessToken', 'tokenType', 'expiresIn', 'user'],
              },
            },
          },
        },
      },
    });
    const refresh = doc.paths['/api/v1/auth/refresh']?.post;
    expect(refresh?.security).toEqual([{ cookie: [] }]);
    expect(refresh?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            properties: {
              data: { required: ['accessToken', 'tokenType', 'expiresIn'] },
            },
          },
        },
      },
    });
    expect(JSON.stringify(login?.responses['200'])).not.toContain(
      '"refreshToken"',
    );
    expect(JSON.stringify(refresh?.responses['200'])).not.toContain(
      '"refreshToken"',
    );
    expect(doc.paths['/api/v1/auth/logout']?.post?.security).toEqual([
      { bearer: [] },
    ]);
    expect(doc.components?.securitySchemes?.cookie).toMatchObject({
      in: 'cookie',
      name: 'refreshToken',
    });
    for (const path of [
      '/api/v1/auth/logout',
      '/api/v1/auth/revoke-refresh-token',
    ]) {
      expect(doc.paths[path]?.post?.responses['200']).toMatchObject({
        content: {
          'application/json': {
            schema: {
              properties: { data: { nullable: true, enum: [null] } },
            },
          },
        },
      });
    }
  });
});
