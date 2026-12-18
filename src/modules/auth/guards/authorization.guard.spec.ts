import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { makeUser, makeUserProfile } from '../../../../test/fixtures/user.js';
import { setupApp } from '../../../config/app.config.js';
import { GobalExeptionfilter } from '../../../common/filter/gobal.exeption.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { UserController } from '../../users/controllers/user.controller.js';
import { UserService } from '../../users/services/user.service.js';
import { UserProfileService } from '../../users/services/user-profile.service.js';
import { UserRole, UserStatus } from '../../users/enums/user.enum.js';
import { toUserResponse } from '../../users/mappers/user-response.mapper.js';
import { GenresController } from '../../genres/genres.controller.js';
import { GenreService } from '../../genres/service/genre.service.js';
import { MangaController } from '../../mangas/mangas.controller.js';
import { MangaService } from '../../mangas/services/mangas.service.js';
import { ChapterController } from '../../chapters/controllers/chapters.controller.js';
import { ChapterPagesController } from '../../chapters/controllers/chapter-pages.controller.js';
import { ChapterService } from '../../chapters/services/chapter.service.js';
import { ChapterPagesService } from '../../chapters/services/chapter-pages.service.js';
import { SessionRepo } from '../repositories/session.repo.js';
import { TokenService } from '../service/token.service.js';
import { UserSession } from '../entities/user-session.entity.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { AuthorizationGuard } from './authorization.guard.js';

describe('Authorization policies over HTTP', () => {
  const user = toUserResponse(makeUser());
  const mangaId = '550e8400-e29b-41d4-a716-446655440002';
  const chapterId = '550e8400-e29b-41d4-a716-446655440003';
  const chapterPath = `/api/v1/mangas/${mangaId}/chapters`;
  const pagesPath = `${chapterPath}/${chapterId}/pages`;
  const protectedRoutes = [
    ['get', '/api/v1/users'],
    ['post', '/api/v1/genres'],
    ['patch', `/api/v1/genres/${mangaId}`],
    ['delete', `/api/v1/genres/${mangaId}`],
    ['post', '/api/v1/mangas'],
    ['patch', `/api/v1/mangas/${mangaId}`],
    ['delete', `/api/v1/mangas/${mangaId}`],
    ['post', `/api/v1/mangas/${mangaId}/cover`],
    ['post', chapterPath],
    ['patch', `${chapterPath}/${chapterId}`],
    ['delete', `${chapterPath}/${chapterId}`],
    ['post', pagesPath],
    ['post', `${pagesPath}/import`],
    ['post', `${pagesPath}/1`],
  ] as const;
  const tokens = new TokenService(
    new JwtService({
      secret: 'authorization-test-secret',
      signOptions: { expiresIn: 900 },
    }),
    new ConfigService(),
  );
  const users = {
    list: vi
      .fn()
      .mockResolvedValue({
        data: [user],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
    findById: vi.fn<UserService['findById']>(),
    register: vi.fn().mockResolvedValue(user),
  };
  const sessions = { findById: vi.fn<SessionRepo['findById']>() };
  const profiles = {
    updateByUserId: vi.fn().mockResolvedValue(makeUserProfile()),
  };
  const mangas = {
    findFeatured: vi.fn().mockResolvedValue([]),
    createManga: vi.fn().mockResolvedValue({ id: mangaId }),
    findById: vi.fn().mockResolvedValue({ id: mangaId }),
    deleteById: vi.fn().mockResolvedValue(undefined),
  };
  const chapters = {
    findById: vi.fn().mockResolvedValue({ id: chapterId, mangaId }),
    deleteById: vi.fn().mockResolvedValue(undefined),
  };
  const pages = { upload: vi.fn().mockResolvedValue({ pageNumber: 1 }) };
  let app: INestApplication<App>;
  let authorization: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        UserController,
        MangaController,
        GenresController,
        ChapterController,
        ChapterPagesController,
      ],
      providers: [
        {
          provide: GenreService,
          useValue: { findAll: vi.fn().mockResolvedValue([]) },
        },
        JwtAuthGuard,
        { provide: APP_GUARD, useClass: AuthorizationGuard },
        { provide: TokenService, useValue: tokens },
        { provide: SessionRepo, useValue: sessions },
        { provide: UserService, useValue: users },
        { provide: UserProfileService, useValue: profiles },
        { provide: MangaService, useValue: mangas },
        { provide: ChapterService, useValue: chapters },
        { provide: ChapterPagesService, useValue: pages },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    setupApp(app);
    app.useGlobalFilters(new GobalExeptionfilter());
    await app.init();
    authorization = `Bearer ${await tokens.signAccessToken(user.id, chapterId)}`;
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    vi.clearAllMocks();
    users.findById.mockResolvedValue({ ...user });
    sessions.findById.mockResolvedValue(
      Object.assign(new UserSession(), {
        id: chapterId,
        userId: user.id,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3600000),
      }),
    );
  });

  it.each(protectedRoutes)('rejects anonymous %s %s', async (method, path) => {
    await request(app.getHttpServer())[method](path).expect(401);
    expect(users.findById).not.toHaveBeenCalled();
    expect(mangas.createManga).not.toHaveBeenCalled();
    expect(chapters.findById).not.toHaveBeenCalled();
    expect(pages.upload).not.toHaveBeenCalled();
  });
  it.each(protectedRoutes)(
    'rejects ordinary users for %s %s',
    async (method, path) => {
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', authorization)
        .expect(403);
      expect(mangas.createManga).not.toHaveBeenCalled();
      expect(chapters.findById).not.toHaveBeenCalled();
      expect(pages.upload).not.toHaveBeenCalled();
    },
  );
  it('allows active admins to list registrations and blocks banned admins', async () => {
    users.findById.mockResolvedValue({ ...user, role: UserRole.ADMIN });
    const response = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', authorization)
      .expect(200);
    expect(response.body.data).toEqual([user]);
    expect(users.list).toHaveBeenCalledTimes(1);
    users.findById.mockResolvedValue({
      ...user,
      role: UserRole.ADMIN,
      status: UserStatus.BANNED,
    });
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', authorization)
      .expect(403);
    expect(users.list).toHaveBeenCalledTimes(1);
  });

  it('allows admins to create manga, delete chapters and upload pages', async () => {
    users.findById.mockResolvedValue({ ...user, role: UserRole.ADMIN });
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .send({ title: 'New manga', slug: 'new-manga' })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`${chapterPath}/${chapterId}`)
      .set('Authorization', authorization)
      .expect(204);
    await request(app.getHttpServer())
      .post(`${pagesPath}/1`)
      .set('Authorization', authorization)
      .attach('image', Buffer.from('image'), 'page.png')
      .expect(201);
    expect(mangas.createManga).toHaveBeenCalledOnce();
    expect(chapters.deleteById).toHaveBeenCalledWith(chapterId);
    expect(pages.upload).toHaveBeenCalledOnce();
  });
  it('allows admins to delete manga trees', async () => {
    users.findById.mockResolvedValue({ ...user, role: UserRole.ADMIN });
    await request(app.getHttpServer())
      .delete(`/api/v1/mangas/${mangaId}`)
      .set('Authorization', authorization)
      .expect(204);
    expect(mangas.deleteById).toHaveBeenCalledWith(mangaId);
  });
  it('rejects anonymous account reads without leaking account fields', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/users/${user.id}`)
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain(user.email);
  });
  it('allows owners to read their account using an uppercase UUID', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/users/${user.id.toUpperCase()}`)
      .set('Authorization', authorization)
      .expect(200);
  });
  it('rejects readers accessing another account', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/users/${mangaId}`)
      .set('Authorization', authorization)
      .expect(403);
    expect(users.findById).toHaveBeenCalledTimes(1);
    expect(users.findById).toHaveBeenCalledWith(user.id);
  });
  it('allows admins to read another account', async () => {
    users.findById.mockResolvedValue({ ...user, role: UserRole.ADMIN });
    await request(app.getHttpServer())
      .get(`/api/v1/users/${mangaId}`)
      .set('Authorization', authorization)
      .expect(200);
    expect(users.findById).toHaveBeenCalledWith(mangaId);
  });
  it('rejects banned admins reading account details', async () => {
    users.findById.mockResolvedValue({
      ...user,
      role: UserRole.ADMIN,
      status: UserStatus.BANNED,
    });
    await request(app.getHttpServer())
      .get(`/api/v1/users/${mangaId}`)
      .set('Authorization', authorization)
      .expect(403);
    expect(users.findById).toHaveBeenCalledTimes(1);
  });
  it('requires authentication for profile updates', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${user.id}/profile`)
      .send({ displayName: 'New' })
      .expect(401);
    expect(profiles.updateByUserId).not.toHaveBeenCalled();
  });
  it('allows the owner to update their profile with an uppercase UUID', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${user.id.toUpperCase()}/profile`)
      .set('Authorization', authorization)
      .send({ displayName: 'New' })
      .expect(200);
    expect(profiles.updateByUserId).toHaveBeenCalledWith(
      user.id.toUpperCase(),
      { displayName: 'New' },
    );
  });
  it.each([UserRole.USER, UserRole.ADMIN])(
    'rejects %s updating another profile',
    async (role) => {
      users.findById.mockResolvedValue({ ...user, role });
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${mangaId}/profile`)
        .set('Authorization', authorization)
        .send({ displayName: 'New' })
        .expect(403);
      expect(profiles.updateByUserId).not.toHaveBeenCalled();
    },
  );
  it('rejects banned admins and applies role changes to existing tokens', async () => {
    users.findById.mockResolvedValue({
      ...user,
      role: UserRole.ADMIN,
      status: UserStatus.BANNED,
    });
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .expect(403);
    users.findById.mockResolvedValue({ ...user, role: UserRole.ADMIN });
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .send({ title: 'New', slug: 'new' })
      .expect(201);
    users.findById.mockResolvedValue({ ...user, role: UserRole.USER });
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .expect(403);
  });
  it('rejects revoked sessions before reading permissions', async () => {
    sessions.findById.mockResolvedValue(null);
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it('rejects deleted accounts and preserves database failures as 500', async () => {
    users.findById.mockRejectedValueOnce(
      new BusinessException(ErrorCode.USER_NOT_FOUND),
    );
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .expect(401);
    users.findById.mockRejectedValueOnce(new Error('database unavailable'));
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .expect(500);
  });
  it('keeps registration and manga reads public', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .send({ email: 'reader@example.com', password: 'Password123' })
      .expect(201);
    await request(app.getHttpServer())
      .get(`/api/v1/mangas/${mangaId}`)
      .expect(200);
    await request(app.getHttpServer()).get('/api/v1/genres').expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/mangas/featured')
      .expect(200);
    expect(sessions.findById).not.toHaveBeenCalled();
  });
  it('documents authentication and errors for each protected operation', () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().addBearerAuth().build(),
    );
    const chapterTemplate = '/api/v1/mangas/{mangaId}/chapters';
    const pagesTemplate = `${chapterTemplate}/{chapterId}/pages`;
    const operations = [
      doc.paths['/api/v1/genres']?.post,
      doc.paths['/api/v1/genres/{id}']?.patch,
      doc.paths['/api/v1/genres/{id}']?.delete,
      doc.paths['/api/v1/mangas']?.post,
      doc.paths['/api/v1/mangas/{id}']?.patch,
      doc.paths['/api/v1/mangas/{id}']?.delete,
      doc.paths['/api/v1/mangas/{id}/cover']?.post,
      doc.paths[chapterTemplate]?.post,
      doc.paths[`${chapterTemplate}/{id}`]?.patch,
      doc.paths[`${chapterTemplate}/{id}`]?.delete,
      doc.paths[pagesTemplate]?.post,
      doc.paths[`${pagesTemplate}/import`]?.post,
      doc.paths[`${pagesTemplate}/{pageNumber}`]?.post,
      doc.paths['/api/v1/users/{id}/profile']?.patch,
      doc.paths['/api/v1/users/{id}']?.get,
    ];
    for (const operation of operations) {
      expect(operation?.security).toEqual([{ bearer: [] }]);
      expect(operation?.responses).toHaveProperty('401');
      expect(operation?.responses).toHaveProperty('403');
    }
  });
});
