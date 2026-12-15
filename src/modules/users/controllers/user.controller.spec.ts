import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { GobalExeptionfilter } from '../../../common/filter/gobal.exeption.js';
import { setupApp } from '../../../config/app.config.js';
import { UserService } from '../services/user.service.js';
import { UserProfileService } from '../services/user-profile.service.js';
import { makeUser, makeUserProfile } from '../../../../test/fixtures/user.js';
import { toUserResponse } from '../mappers/user-response.mapper.js';
import { toUserProfileResponse } from '../mappers/user-profile-response.mapper.js';
import { UserController } from './user.controller.js';

const id = '550e8400-e29b-41d4-a716-446655440000';
const password = '  PasswordABC123  ';
const user = toUserResponse(makeUser());
const profile = toUserProfileResponse(makeUserProfile());
const users = {
  list: vi.fn<UserService['list']>(),
  register: vi.fn<UserService['register']>(),
  findById: vi.fn<UserService['findById']>(),
};
const profiles = {
  findByUserId: vi.fn<UserProfileService['findByUserId']>(),
  updateByUserId: vi.fn<UserProfileService['updateByUserId']>(),
};
let app: INestApplication<App>;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [UserController],
    providers: [
      { provide: UserService, useValue: users },
      { provide: UserProfileService, useValue: profiles },
    ],
  }).compile();
  app = module.createNestApplication<INestApplication<App>>({ logger: false });
  setupApp(app);
  app.useGlobalFilters(new GobalExeptionfilter());
  await app.init();
});

beforeEach(() => {
  vi.resetAllMocks();
  users.register.mockResolvedValue(user);
  users.findById.mockResolvedValue(user);
  profiles.findByUserId.mockResolvedValue(profile);
  profiles.updateByUserId.mockResolvedValue(profile);
});

afterAll(async () => {
  await app?.close();
});

describe('UserController HTTP', () => {
  it('lists registered accounts with pagination metadata', async () => {
    users.list.mockResolvedValueOnce({
      data: [user],
      meta: { page: 2, limit: 20, total: 21, totalPages: 2 },
    });
    const response = await request(app.getHttpServer())
      .get('/api/v1/users?page=2&search=reader')
      .expect(200);
    expect(users.list).toHaveBeenCalledWith({
      page: 2,
      limit: 20,
      search: 'reader',
    });
    expect(response.body.data).toEqual([user]);
    expect(response.body.meta.total).toBe(21);
  });

  it.each([
    'page=0',
    'limit=51',
    'page=1.5',
    'page=1000001',
    'search=',
    'role=ADMIN',
  ])('rejects invalid directory query %s', async (query) => {
    await request(app.getHttpServer())
      .get(`/api/v1/users?${query}`)
      .expect(400);
    expect(users.list).not.toHaveBeenCalled();
  });

  it('registers only the account', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/users')
      .send({
        email: ' User@Example.com ',
        password,
      })
      .expect(201);
    expect(users.register).toHaveBeenCalledWith({
      email: user.email,
      password,
    });
    expect(response.body.data).toMatchObject({
      id,
      email: user.email,
    });
    expect(response.body.data).not.toHaveProperty('profile');
    expect(response.body.data).not.toHaveProperty('passwordHash');
    expect(response.body.data).not.toHaveProperty('googleSub');
  });

  it('accepts only email and password for registration', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .send({ email: user.email, password })
      .expect(201);
    expect(users.register).toHaveBeenCalledWith({
      email: user.email,
      password,
    });
  });

  it('gets the account without profile fields', async () => {
    const result = await request(app.getHttpServer())
      .get(`/api/v1/users/${id}`)
      .expect(200);
    expect(users.findById).toHaveBeenCalledWith(id);
    expect(result.body.data).toMatchObject({ id, email: user.email });
    expect(result.body.data).not.toHaveProperty('profile');
  });

  it('gets a profile by the user ID', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/users/${id}/profile`)
      .expect(200);
    expect(profiles.findByUserId).toHaveBeenCalledWith(id);
  });

  it('updates profile fields and allows clearing nullable values', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${id}/profile`)
      .send({ displayName: ' Nguyễn An ', avatarUrl: null, bio: null })
      .expect(200);
    expect(profiles.updateByUserId).toHaveBeenCalledWith(id, {
      displayName: 'Nguyễn An',
      avatarUrl: null,
      bio: null,
    });
  });

  it.each([
    { email: 'invalid' },
    { role: 'ADMIN' },
    { passwordHash: 'hash' },
    { password: undefined },
    { password: 'short' },
    { password: 'a'.repeat(129) },
    { password: null },
    { googleSub: 'google' },
    { status: 'ACTIVE' },
    { emailVerifiedAt: '2026-01-01T00:00:00Z' },
    { profile: { displayName: 'An' } },
    { profile: { displayName: 'An', userId: id } },
  ])('rejects invalid or privileged creation input %j', async (patch) => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/users')
      .send({ email: user.email, password, ...patch })
      .expect(400);
    expect(result.body.error.code).toBe('VALIDATION_FAILED');
    expect(users.register).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { role: 'ADMIN' },
    { userId: id },
    { displayName: ' ' },
    { avatarUrl: 'javascript:alert(1)' },
  ])('rejects invalid profile updates %j', async (body) => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${id}/profile`)
      .send(body)
      .expect(400);
    expect(profiles.updateByUserId).not.toHaveBeenCalled();
  });

  it('rejects malformed UUIDs before calling services', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/invalid').expect(400);
    await request(app.getHttpServer())
      .get('/api/v1/users/invalid/profile')
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/v1/users/invalid/profile')
      .send({ bio: null })
      .expect(400);
    expect(users.findById).not.toHaveBeenCalled();
    expect(profiles.findByUserId).not.toHaveBeenCalled();
    expect(profiles.updateByUserId).not.toHaveBeenCalled();
  });

  it('preserves the duplicate email business error', async () => {
    users.register.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_EMAIL_ALREADY_EXISTS),
    );
    const result = await request(app.getHttpServer())
      .post('/api/v1/users')
      .send({ email: user.email, password })
      .expect(409);
    expect(result.body.error.code).toBe('USER_EMAIL_ALREADY_EXISTS');
  });

  it('preserves user and profile not-found errors', async () => {
    users.findById.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_NOT_FOUND),
    );
    profiles.findByUserId.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_PROFILE_NOT_FOUND),
    );
    profiles.updateByUserId.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_NOT_FOUND),
    );
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/users/${id}`)
          .expect(404)
      ).body.error.code,
    ).toBe('USER_NOT_FOUND');
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/users/${id}/profile`)
          .expect(404)
      ).body.error.code,
    ).toBe('USER_PROFILE_NOT_FOUND');
    expect(
      (
        await request(app.getHttpServer())
          .patch(`/api/v1/users/${id}/profile`)
          .send({ bio: null })
          .expect(404)
      ).body.error.code,
    ).toBe('USER_NOT_FOUND');
  });

  it('documents strict request bodies and safe user responses', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Users').setVersion('1').build(),
    );
    expect(doc.paths['/api/v1/users']?.post?.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: {
            additionalProperties: false,
            required: ['email', 'password'],
            properties: {
              password: { minLength: 8, maxLength: 128, writeOnly: true },
            },
          },
        },
      },
    });
    expect(
      JSON.stringify(doc.paths['/api/v1/users']?.post?.requestBody),
    ).not.toContain('passwordHash');
    expect(
      JSON.stringify(doc.paths['/api/v1/users/{id}']?.get?.responses['200']),
    ).not.toContain('googleSub');
    expect(doc.paths['/api/v1/users/{id}/profile']?.patch).toBeDefined();
  });
});
