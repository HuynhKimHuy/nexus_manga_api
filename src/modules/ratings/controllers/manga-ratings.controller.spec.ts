import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { setupApp } from '../../../config/app.config.js';
import { GobalExeptionfilter } from '../../../common/filter/gobal.exeption.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { AuthorizationGuard } from '../../auth/guards/authorization.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { TokenService } from '../../auth/service/token.service.js';
import { UserService } from '../../users/services/user.service.js';
import { UserRole, UserStatus } from '../../users/enums/user.enum.js';
import { MangaRatingService } from '../services/maga-rating.service.js';
import { MangaRatingsController } from './manga-ratings.controller.js';
import { makeTestJwt } from '../../../../test/fixtures/jwt.js';

const mangaId = '550e8400-e29b-41d4-a716-446655440000';
const userId = '550e8400-e29b-41d4-a716-446655440001';
const path = `/api/v1/mangas/${mangaId}/ratings`;
const jwt = makeTestJwt();
const ratings = {
  getRatingSummary: vi.fn<MangaRatingService['getRatingSummary']>(),
  myRating: vi.fn<MangaRatingService['myRating']>(),
  rateManga: vi.fn<MangaRatingService['rateManga']>(),
};
const users = { findById: vi.fn() };
let app: INestApplication<App>;
let authorization: string;

beforeAll(async () => {
  const module = await Test.createTestingModule({
    controllers: [MangaRatingsController],
    providers: [
      { provide: MangaRatingService, useValue: ratings },
      { provide: UserService, useValue: users },
      {
        provide: TokenService,
        useValue: {
          verifyAccessToken: (token: string) => jwt.verifyAsync(token),
        },
      },
      JwtAuthGuard,
      { provide: APP_GUARD, useClass: AuthorizationGuard },
    ],
  }).compile();
  app = module.createNestApplication<INestApplication<App>>({ logger: false });
  setupApp(app);
  app.useGlobalFilters(new GobalExeptionfilter());
  await app.init();
  authorization = `Bearer ${await jwt.signAsync({ sub: userId, tokenUse: 'access' })}`;
});

beforeEach(() => {
  vi.resetAllMocks();
  users.findById.mockResolvedValue({
    id: userId,
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
  });
  ratings.getRatingSummary.mockResolvedValue({
    averageScore: null,
    ratingCount: 0,
  });
  ratings.myRating.mockResolvedValue({ myScore: null });
  ratings.rateManga.mockResolvedValue({
    averageScore: 4,
    ratingCount: 1,
    myScore: 4,
  });
});

afterAll(async () => {
  await app?.close();
});

it('exposes the public summary without requiring authentication', async () => {
  const response = await request(app.getHttpServer()).get(path).expect(200);
  expect(response.body).toMatchObject({
    success: true,
    data: { averageScore: null, ratingCount: 0 },
    error: null,
  });
  expect(users.findById).not.toHaveBeenCalled();
  expect(ratings.getRatingSummary).toHaveBeenCalledWith(mangaId);
});

it('uses only the verified JWT account for personal reads and writes', async () => {
  await request(app.getHttpServer())
    .get(`${path}/me`)
    .set('Authorization', authorization)
    .expect(200);
  expect(ratings.myRating).toHaveBeenCalledWith(mangaId, userId);
  const response = await request(app.getHttpServer())
    .put(`${path}/me`)
    .set('Authorization', authorization)
    .send({ score: 4 })
    .expect(200);
  expect(ratings.rateManga).toHaveBeenCalledWith(mangaId, userId, 4);
  expect(response.body.data).toEqual({
    averageScore: 4,
    ratingCount: 1,
    myScore: 4,
  });
});

it.each([
  {},
  { score: 0 },
  { score: 6 },
  { score: 1.5 },
  { score: '4' },
  { score: null },
  { score: true },
  { score: 4, userId },
  { score: 4, mangaId },
])('rejects invalid input %j before calling the service', async (body) => {
  await request(app.getHttpServer())
    .put(`${path}/me`)
    .set('Authorization', authorization)
    .send(body)
    .expect(400);
  expect(ratings.rateManga).not.toHaveBeenCalled();
});

it.each([1, 5])('accepts boundary score %s', async (score) => {
  await request(app.getHttpServer())
    .put(`${path}/me`)
    .set('Authorization', authorization)
    .send({ score })
    .expect(200);
  expect(ratings.rateManga).toHaveBeenCalledWith(mangaId, userId, score);
});

it('validates UUIDs for all routes and normalizes uppercase UUIDs', async () => {
  const invalid = '/api/v1/mangas/invalid/ratings';
  await request(app.getHttpServer()).get(invalid).expect(400);
  await request(app.getHttpServer())
    .get(`${invalid}/me`)
    .set('Authorization', authorization)
    .expect(400);
  await request(app.getHttpServer())
    .put(`${invalid}/me`)
    .set('Authorization', authorization)
    .send({ score: 4 })
    .expect(400);
  expect(ratings.getRatingSummary).not.toHaveBeenCalled();
  expect(ratings.myRating).not.toHaveBeenCalled();
  expect(ratings.rateManga).not.toHaveBeenCalled();
  await request(app.getHttpServer())
    .get(path.replace(mangaId, mangaId.toUpperCase()))
    .expect(200);
  expect(ratings.getRatingSummary).toHaveBeenCalledWith(mangaId);
});

it.each(['get', 'put'] as const)(
  'rejects missing, invalid and expired tokens on %s /me',
  async (method) => {
    const expired = `Bearer ${await jwt.signAsync({ sub: userId, tokenUse: 'access' }, { expiresIn: -1 })}`;
    for (const token of [undefined, 'Bearer invalid', expired]) {
      const req = request(app.getHttpServer())[method](`${path}/me`);
      if (token) req.set('Authorization', token);
      await req.send({ score: 4 }).expect(401);
    }
    expect(ratings.myRating).not.toHaveBeenCalled();
    expect(ratings.rateManga).not.toHaveBeenCalled();
  },
);

it.each(['get', 'put'] as const)(
  'rejects banned and deleted accounts on %s /me',
  async (method) => {
    users.findById.mockResolvedValueOnce({
      role: UserRole.USER,
      status: UserStatus.BANNED,
    });
    await request(app.getHttpServer())
      [method](`${path}/me`)
      .set('Authorization', authorization)
      .send({ score: 4 })
      .expect(403);
    users.findById.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_NOT_FOUND),
    );
    await request(app.getHttpServer())
      [method](`${path}/me`)
      .set('Authorization', authorization)
      .send({ score: 4 })
      .expect(401);
    expect(ratings.myRating).not.toHaveBeenCalled();
    expect(ratings.rateManga).not.toHaveBeenCalled();
  },
);

it('preserves manga-not-found business errors on all routes', async () => {
  const error = new BusinessException(ErrorCode.MANGA_NOT_FOUND);
  ratings.getRatingSummary.mockRejectedValueOnce(error);
  ratings.myRating.mockRejectedValueOnce(error);
  ratings.rateManga.mockRejectedValueOnce(error);
  for (const [method, url] of [
    ['get', path],
    ['get', `${path}/me`],
    ['put', `${path}/me`],
  ] as const) {
    const response = await request(app.getHttpServer())
      [method](url)
      .set('Authorization', authorization)
      .send({ score: 4 })
      .expect(404);
    expect(response.body.error.code).toBe('MANGA_NOT_FOUND');
  }
});

it('documents public and bearer routes, strict input, envelopes and cache policy', () => {
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Ratings')
      .setVersion('1')
      .addBearerAuth()
      .build(),
  );
  const base = doc.paths['/api/v1/mangas/{mangaId}/ratings'];
  const me = doc.paths['/api/v1/mangas/{mangaId}/ratings/me'];
  expect(base?.get?.security ?? []).toEqual([]);
  expect(me?.get?.security).toEqual([{ bearer: [] }]);
  expect(me?.put?.security).toEqual([{ bearer: [] }]);
  expect(me?.put?.requestBody).toMatchObject({
    content: {
      'application/json': {
        schema: {
          additionalProperties: false,
          required: ['score'],
          properties: { score: { type: 'integer', minimum: 1, maximum: 5 } },
        },
      },
    },
  });
  expect(me?.get?.responses['200']).toMatchObject({
    headers: { 'Cache-Control': { schema: { example: 'no-store' } } },
  });
  expect(me?.put?.responses['200']).toMatchObject({
    content: {
      'application/json': {
        schema: {
          properties: {
            data: {
              properties: {
                averageScore: expect.any(Object),
                ratingCount: expect.any(Object),
                myScore: expect.any(Object),
              },
            },
          },
        },
      },
    },
  });
});
