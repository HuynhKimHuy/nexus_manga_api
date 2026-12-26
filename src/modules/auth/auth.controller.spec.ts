import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { makeUser } from '../../../test/fixtures/user.js';
import { makeTestJwt, otherTestJwtKeys } from '../../../test/fixtures/jwt.js';
import type { UserService } from '../users/services/user.service.js';
import type { PasswordHashService } from '../users/services/password-hash.service.js';
import { BusinessException } from '../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../common/filter/errors/error-code.js';
import { GobalExeptionfilter } from '../../common/filter/gobal.exeption.js';
import { setupApp } from '../../config/app.config.js';
import { UserStatus } from '../users/enums/user.enum.js';
import { toUserResponse } from '../users/mappers/user-response.mapper.js';
import {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
} from './constants/refresh-cookie.constant.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './service/auth.service.js';
import { TokenService } from './service/token.service.js';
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
  };
  const jwt = makeTestJwt();
  const tokens = new TokenService(
    jwt,
    new ConfigService({
      JWT_ACCESS_EXPIRES_IN: 900,
      JWT_REFRESH_EXPIRES_IN: 3600,
    }),
  );
  const database = {
    query: vi.fn(),
    transaction: vi.fn(),
    getRepository: vi.fn(),
  };
  const users = {
    findById: vi.fn<UserService['findById']>(),
    findByEmailWithPassword: vi.fn<UserService['findByEmailWithPassword']>(),
  };
  const passwords = { verify: vi.fn<PasswordHashService['verify']>() };
  const service = new AuthService(
    users as unknown as UserService,
    passwords as unknown as PasswordHashService,
    tokens,
  );
  const userId = makeUser().id;
  const password = ' Password123 ';
  const response: LoginResult = {
    response: {
      accessToken: 'signed-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
      user: toUserResponse(makeUser()),
    },
    refreshToken: '',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  };
  const refreshed: RefreshResult = {
    response: {
      accessToken: 'new-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
    refreshToken: response.refreshToken,
    expiresAt: response.expiresAt,
  };
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: DataSource, useValue: database },
        { provide: TokenService, useValue: tokens },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    setupApp(app);
    app.useGlobalFilters(new GobalExeptionfilter());
    await app.init();
    response.response.accessToken = await tokens.signAccessToken(userId);
    response.refreshToken = await tokens.signRefreshToken(userId);
    const claims = await tokens.verifyRefreshToken(response.refreshToken);
    response.expiresAt = new Date(claims.exp * 1000);
    refreshed.response.accessToken = response.response.accessToken;
    refreshed.refreshToken = response.refreshToken;
    refreshed.expiresAt = response.expiresAt;
  });

  beforeEach(() => {
    vi.resetAllMocks();
    auth.login.mockResolvedValue(response);
    auth.refresh.mockResolvedValue(refreshed);
    users.findById.mockResolvedValue(toUserResponse(makeUser()));
    users.findByEmailWithPassword.mockResolvedValue(makeUser());
    passwords.verify.mockResolvedValue(true);
  });

  afterAll(async () => app.close());
  afterEach(() => {
    for (const call of Object.values(database))
      expect(call).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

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
    expect(JSON.stringify(result.body)).not.toContain(response.refreshToken);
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

  it('preserves the refresh cookie until the browser clears it on revoke', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password })
      .expect(200);
    await client.post('/api/v1/auth/refresh').expect(200);
    expect(auth.refresh).toHaveBeenCalledWith(response.refreshToken);
    await client.post('/api/v1/auth/revoke-refresh-token').expect(200);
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

  it('preserves the refresh token and expiry and returns only an access token response', async () => {
    auth.refresh.mockImplementation((token) => service.refresh(token));
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${response.refreshToken}`)
      .expect(200);
    expect(auth.refresh).toHaveBeenCalledWith(response.refreshToken);
    expect(result.body.data).toMatchObject({
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    await expect(
      tokens.verifyAccessToken(result.body.data.accessToken),
    ).resolves.toMatchObject({ sub: userId, tokenUse: 'access' });
    expect(accessTokenResponseSchema.safeParse(result.body.data).success).toBe(
      true,
    );
    expect(JSON.stringify(result.body)).not.toContain(response.refreshToken);
    expectCookie(
      result.headers['set-cookie'],
      refreshed.refreshToken,
      refreshed.expiresAt,
    );
  });

  it('keeps the same refresh token and expiry across repeated refreshes', async () => {
    auth.refresh.mockImplementation((token) => service.refresh(token));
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
    expectCookie(
      first.headers['set-cookie'],
      response.refreshToken,
      response.expiresAt,
    );
    const nextCookie = (
      first.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    const second = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', nextCookie)
      .expect(200);
    expectCookie(
      second.headers['set-cookie'],
      response.refreshToken,
      response.expiresAt,
    );
    expect(auth.refresh).toHaveBeenNthCalledWith(1, response.refreshToken);
    expect(auth.refresh).toHaveBeenNthCalledWith(2, response.refreshToken);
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
        .set('Cookie', 'refreshToken=cookie-token.payload.signature')
        .send({ refreshToken: 'body-token' })
        .expect(400);
      expect(result.body.error.code).toBe('VALIDATION_FAILED');
      expect(auth.refresh).not.toHaveBeenCalled();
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
        .set('Cookie', 'refreshToken=old-token.payload.signature')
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
      .set('Cookie', 'refreshToken=old-token.payload.signature')
      .expect(500);
    expect(result.headers['set-cookie']).toBeUndefined();
  });
  describe.each(['logout', 'revoke-refresh-token'] as const)(
    '%s cookie cleanup',
    (endpoint) => {
      it.each(['missing', 'valid', 'expired', 'wrong-signature', 'malformed'])(
        'returns 200 and clears the cookie with %s access credentials',
        async (state) => {
          const operation = request(app.getHttpServer())
            .post(`/api/v1/auth/${endpoint}`)
            .set('Cookie', `${REFRESH_COOKIE_NAME}=${response.refreshToken}`);
          if (state !== 'missing') {
            const signer =
              state === 'wrong-signature' ? makeTestJwt(otherTestJwtKeys) : jwt;
            const accessToken =
              state === 'malformed'
                ? 'invalid-jwt'
                : await signer.signAsync(
                    { sub: userId, tokenUse: 'access' },
                    { expiresIn: state === 'expired' ? -1 : 900 },
                  );
            operation.set('Authorization', `Bearer ${accessToken}`);
          }
          const result = await operation.expect(200);
          expect(result.body).toMatchObject({
            success: true,
            statusCode: 200,
            data: null,
            error: null,
          });
          expectClearedCookie(result.headers['set-cookie']);
          expect(auth.login).not.toHaveBeenCalled();
          expect(auth.refresh).not.toHaveBeenCalled();
          expect(users.findById).not.toHaveBeenCalled();
        },
      );

      it.each([undefined, '', 'invalid-token', 'invalid%20token'])(
        'clears absent or malformed refresh cookies without verification: %s',
        async (cookie) => {
          const accessToken = await tokens.signAccessToken(userId);
          const operation = request(app.getHttpServer())
            .post(`/api/v1/auth/${endpoint}`)
            .set('Authorization', `Bearer ${accessToken}`);
          if (cookie !== undefined)
            operation.set('Cookie', `${REFRESH_COOKIE_NAME}=${cookie}`);
          const result = await operation.expect(200);
          expectClearedCookie(result.headers['set-cookie']);
        },
      );

      it.each(['test', 'production'])(
        'clears cookies with the same creation attributes in %s',
        async (environment) => {
          vi.stubEnv('NODE_ENV', environment);
          const login = await request(app.getHttpServer())
            .post('/api/v1/auth/login')
            .send({ email: 'user@example.com', password })
            .expect(200);
          expectCookie(
            login.headers['set-cookie'],
            response.refreshToken,
            response.expiresAt,
          );
          const accessToken = await tokens.signAccessToken(userId);
          const result = await request(app.getHttpServer())
            .post(`/api/v1/auth/${endpoint}`)
            .set('Authorization', `Bearer ${accessToken}`)
            .set('Cookie', `${REFRESH_COOKIE_NAME}=${response.refreshToken}`)
            .expect(200);
          expectClearedCookie(result.headers['set-cookie']);
          const attributes = (cookie: string) =>
            cookie
              .split(';')
              .map((part) => part.trim())
              .filter((part) =>
                /^(Path=|HttpOnly$|SameSite=|Secure$)/.test(part),
              )
              .sort();
          expect(attributes(result.headers['set-cookie'][0])).toEqual(
            attributes(login.headers['set-cookie'][0]),
          );
        },
      );

      it('keeps copied JWTs valid until their original expiry after clearing the browser cookie', async () => {
        const copiedRefreshToken = response.refreshToken;
        const copiedAccessToken = await tokens.signAccessToken(userId);
        const originalClaims =
          await tokens.verifyRefreshToken(copiedRefreshToken);
        const result = await request(app.getHttpServer())
          .post(`/api/v1/auth/${endpoint}`)
          .set('Authorization', `Bearer ${copiedAccessToken}`)
          .set('Cookie', `${REFRESH_COOKIE_NAME}=${copiedRefreshToken}`)
          .expect(200);
        expectClearedCookie(result.headers['set-cookie']);
        await expect(
          tokens.verifyRefreshToken(copiedRefreshToken),
        ).resolves.toEqual(originalClaims);
        await expect(
          tokens.verifyAccessToken(copiedAccessToken),
        ).resolves.toMatchObject({ sub: userId, tokenUse: 'access' });
        auth.refresh.mockImplementation((token) => service.refresh(token));
        const replay = await request(app.getHttpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', `${REFRESH_COOKIE_NAME}=${copiedRefreshToken}`)
          .expect(200);
        expectCookie(
          replay.headers['set-cookie'],
          copiedRefreshToken,
          response.expiresAt,
        );

        await expect(
          jwt.verifyAsync(copiedRefreshToken, {
            clockTimestamp: originalClaims.exp,
          }),
        ).rejects.toMatchObject({ name: 'TokenExpiredError' });
      });

      it('rejects account IDs supplied in the request body', async () => {
        const token = await tokens.signAccessToken(userId);
        await request(app.getHttpServer())
          .post(`/api/v1/auth/${endpoint}`)
          .set('Authorization', `Bearer ${token}`)
          .send({ userId: 'someone-else' })
          .expect(400);
      });
    },
  );

  describe('refresh with real RSA JWT verification', () => {
    beforeEach(() => {
      auth.refresh.mockImplementation((token) => service.refresh(token));
    });

    it.each(['access-token', 'wrong-signature', 'expired'])(
      'returns 401 and clears the refresh cookie for a %s JWT',
      async (state) => {
        const signer =
          state === 'wrong-signature' ? makeTestJwt(otherTestJwtKeys) : jwt;
        const token = await signer.signAsync(
          {
            sub: userId,
            tokenUse: state === 'access-token' ? 'access' : 'refresh',
          },
          { expiresIn: state === 'expired' ? -1 : 3600 },
        );
        const result = await request(app.getHttpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', `${REFRESH_COOKIE_NAME}=${token}`)
          .expect(401);
        expect(result.body.error.code).toBe('UNAUTHORIZED');
        expectClearedCookie(result.headers['set-cookie']);
        expect(users.findById).not.toHaveBeenCalled();
      },
    );

    it('rejects a currently banned user after verifying their refresh JWT', async () => {
      users.findById.mockResolvedValueOnce(
        toUserResponse(makeUser({ status: UserStatus.BANNED })),
      );
      const result = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', `${REFRESH_COOKIE_NAME}=${response.refreshToken}`)
        .expect(403);
      expect(result.body.error.code).toBe('FORBIDDEN');
      expectClearedCookie(result.headers['set-cookie']);
    });
  });

  it('logs in using the real service and RSA fixture without persisting sessions', async () => {
    auth.login.mockImplementation((dto) => service.login(dto));
    const result = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password })
      .expect(200);
    await expect(
      tokens.verifyAccessToken(result.body.data.accessToken),
    ).resolves.toMatchObject({ sub: userId, tokenUse: 'access' });
    const cookie = (
      result.headers['set-cookie'] as unknown as string[]
    )[0].split(';')[0];
    const token = cookie.slice(cookie.indexOf('=') + 1);
    const claims = await tokens.verifyRefreshToken(token);
    expectCookie(
      result.headers['set-cookie'],
      token,
      new Date(claims.exp * 1000),
    );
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
    expect(doc.paths['/api/v1/auth/logout']?.post?.security ?? []).toEqual([]);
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
