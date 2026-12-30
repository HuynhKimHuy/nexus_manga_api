import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';
import { testAuthorization } from './helpers/test-authorization.js';
import { Mangas } from '../src/modules/mangas/entities/mangas.entity.js';
import { Chapters } from '../src/modules/chapters/entities/chapters.entity.js';
import {
  User,
  UserRole,
  UserStatus,
} from '../src/modules/users/entities/user.entity.js';
import { ChapterReadEventEntity } from '../src/modules/reads/entities/chaper-read-event.entity.js';
import { ChapterReadEventRepo } from '../src/modules/reads/repositories/chapter-read-envent.js';
import { READER_COOKIE_NAME } from '../src/modules/reads/controllers/chapter-read-event.controller.js';

describe.skipIf(!postgresTestsEnabled)(
  'Chapter reads HTTP + PostgreSQL',
  () => {
    let app: INestApplication<App>;
    let db: DataSource;
    let manga: Mangas;
    let chapter: Chapters;
    let user: User;
    let authorization: string;
    const cookie = () => `${READER_COOKIE_NAME}=${randomUUID()}`;
    const path = () => `/api/v1/mangas/${manga.id}/chapters/${chapter.id}/read`;
    const stats = async () => ({
      events: await db
        .getRepository(ChapterReadEventEntity)
        .countBy({ chapterId: chapter.id }),
      views: (await db.getRepository(Mangas).findOneByOrFail({ id: manga.id }))
        .views,
    });

    beforeAll(async () => {
      app = await createPostgresTestApp();
      // Keep one listener open while concurrent Supertest requests share it.
      await app.listen(0, '127.0.0.1');
      db = app.get(DataSource);
      user = await db.getRepository(User).save({
        email: `qa-reads-${randomUUID()}@example.com`,
        role: UserRole.USER,
      });
      authorization = await testAuthorization(app, user.id);
    });

    beforeEach(async () => {
      manga = await db.getRepository(Mangas).save({
        title: 'Read events',
        slug: `qa-reads-${randomUUID()}`,
        updatedAt: new Date('2000-01-01T00:00:00.000Z'),
      });
      chapter = await db.getRepository(Chapters).save({
        mangaId: manga.id,
        number: '1',
        status: 'published',
      });
      await db.query(
        `
      INSERT INTO tbl_chapter_pages
        (id, chapter_id, page_number, object_key, content_type, size_bytes, upload_status)
      VALUES ($1, $2, 1, $3, 'image/png', 8, 'ready')
    `,
        [randomUUID(), chapter.id, `qa-reads/${randomUUID()}.png`],
      );
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      if (!db || !manga) return;
      await db.query(
        'DELETE FROM tbl_chapter_pages WHERE chapter_id IN (SELECT id FROM tbl_chapters WHERE manga_id = $1)',
        [manga.id],
      );
      await db.getRepository(Chapters).delete({ mangaId: manga.id });
      await db.getRepository(Mangas).delete(manga.id);
    });

    afterAll(async () => {
      try {
        if (user) await db.getRepository(User).delete(user.id);
      } finally {
        await app?.close();
      }
    });

    it('issues a guest cookie, returns the envelope, and suppresses a reload', async () => {
      const first = await request(app.getHttpServer()).post(path()).expect(200);
      expect(first.body).toMatchObject({
        success: true,
        data: { counted: true },
        error: null,
      });
      expect(first.headers['cache-control']).toBe('no-store');
      const cookies = first.headers['set-cookie'] as unknown as string[];
      const readerCookie = cookies.find((value) =>
        value.startsWith(`${READER_COOKIE_NAME}=`),
      )!;
      expect(readerCookie).toContain('HttpOnly');
      expect(readerCookie).toContain('SameSite=Lax');
      expect(readerCookie).toContain('Path=/api/v1/mangas');
      const second = await request(app.getHttpServer())
        .post(path())
        .set('Cookie', readerCookie.split(';')[0])
        .expect(200);
      expect(second.body.data.counted).toBe(false);
      expect(await stats()).toEqual({ events: 1, views: '1' });
      expect(
        (await db.getRepository(Mangas).findOneByOrFail({ id: manga.id }))
          .updatedAt,
      ).toEqual(manga.updatedAt);
    });

    it('counts only once across simultaneous requests including uppercase UUIDs', async () => {
      const guestId = randomUUID();
      const sharedCookie = `${READER_COOKIE_NAME}=${guestId}`;
      const uppercaseCookie = `${READER_COOKIE_NAME}=${guestId.toUpperCase()}`;
      const uppercasePath = `/api/v1/mangas/${manga.id.toUpperCase()}/chapters/${chapter.id.toUpperCase()}/read`;
      const responses = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          request(app.getHttpServer())
            .post(index % 2 ? uppercasePath : path())
            .set('Cookie', index % 2 ? uppercaseCookie : sharedCookie)
            .expect(200),
        ),
      );
      expect(
        responses.filter((response) => response.body.data.counted),
      ).toHaveLength(1);
      expect(await stats()).toEqual({ events: 1, views: '1' });
    });

    it('counts different readers independently without losing increments', async () => {
      await Promise.all(
        Array.from({ length: 8 }, () =>
          request(app.getHttpServer())
            .post(path())
            .set('Cookie', cookie())
            .expect(200),
        ),
      );
      expect(await stats()).toEqual({ events: 8, views: '8' });
    });

    it('counts the same reader again after 30 minutes', async () => {
      const sharedCookie = cookie();
      await request(app.getHttpServer())
        .post(path())
        .set('Cookie', sharedCookie)
        .expect(200);
      await db.query(
        "UPDATE tbl_chapter_read_events SET created_at = clock_timestamp() - INTERVAL '30 minutes' WHERE chapter_id = $1",
        [chapter.id],
      );
      const response = await request(app.getHttpServer())
        .post(path())
        .set('Cookie', sharedCookie)
        .expect(200);
      expect(response.body.data.counted).toBe(true);
      expect(await stats()).toEqual({ events: 2, views: '2' });
    });

    it('uses the authenticated account across browsers instead of the guest cookie', async () => {
      const first = await request(app.getHttpServer())
        .post(path())
        .set('Authorization', authorization)
        .set('Cookie', cookie())
        .expect(200);
      const second = await request(app.getHttpServer())
        .post(path())
        .set('Authorization', authorization)
        .set('Cookie', cookie())
        .expect(200);
      expect(first.body.data.counted).toBe(true);
      expect(second.body.data.counted).toBe(false);
      expect(first.headers['set-cookie']).toBeUndefined();
      expect(
        await db
          .getRepository(ChapterReadEventEntity)
          .findOneByOrFail({ chapterId: chapter.id }),
      ).toMatchObject({ readerKey: `user:${user.id}` });
      expect(await stats()).toEqual({ events: 1, views: '1' });
    });

    it('rejects invalid bearer tokens', async () => {
      await request(app.getHttpServer())
        .post(path())
        .set('Authorization', 'Bearer invalid')
        .expect(401);
      expect(await stats()).toEqual({ events: 0, views: '0' });
    });

    it('rejects banned accounts even with an existing token', async () => {
      await db
        .getRepository(User)
        .update(user.id, { status: UserStatus.BANNED });
      try {
        await request(app.getHttpServer())
          .post(path())
          .set('Authorization', authorization)
          .expect(403);
        expect(await stats()).toEqual({ events: 0, views: '0' });
      } finally {
        await db
          .getRepository(User)
          .update(user.id, { status: UserStatus.ACTIVE });
      }
    });

    it.each(['draft', 'no-pages', 'pending-pages', 'wrong-manga', 'missing'])(
      'rejects an unavailable chapter: %s',
      async (scenario) => {
        let url = path();
        if (scenario === 'draft')
          await db
            .getRepository(Chapters)
            .update(chapter.id, { status: 'draft' });
        if (scenario === 'no-pages')
          await db.query(
            'DELETE FROM tbl_chapter_pages WHERE chapter_id = $1',
            [chapter.id],
          );
        if (scenario === 'pending-pages')
          await db.query(
            "UPDATE tbl_chapter_pages SET upload_status = 'pending' WHERE chapter_id = $1",
            [chapter.id],
          );
        if (scenario === 'wrong-manga')
          url = url.replace(manga.id, randomUUID());
        if (scenario === 'missing') url = url.replace(chapter.id, randomUUID());
        const response = await request(app.getHttpServer())
          .post(url)
          .expect(404);
        expect(response.body.error.code).toBe('CHAPTER_NOT_FOUND');
        expect(await stats()).toEqual({ events: 0, views: '0' });
      },
    );

    it('rejects malformed UUIDs and caller-supplied reader keys', async () => {
      await request(app.getHttpServer())
        .post(path().replace(chapter.id, 'invalid'))
        .expect(400);
      await request(app.getHttpServer())
        .post(path().replace(manga.id, 'invalid'))
        .expect(400);
      await request(app.getHttpServer())
        .post(path())
        .send({ readerKey: 'spoofed' })
        .expect(400);
      expect(await stats()).toEqual({ events: 0, views: '0' });
    });

    it('replaces a malformed guest cookie', async () => {
      const response = await request(app.getHttpServer())
        .post(path())
        .set('Cookie', `${READER_COOKIE_NAME}=invalid`)
        .expect(200);
      expect(response.headers['set-cookie']).toBeDefined();
      expect(await stats()).toEqual({ events: 1, views: '1' });
    });

    it('rolls back both event and counter when a write fails', async () => {
      const repo = app.get(ChapterReadEventRepo);
      const increment = repo.incrementMangaViews.bind(repo);
      vi.spyOn(repo, 'incrementMangaViews').mockImplementationOnce(
        async (manager, mangaId) => {
          await increment(manager, mangaId);
          throw new Error('Simulated failure after increment');
        },
      );
      const sharedCookie = cookie();
      await request(app.getHttpServer())
        .post(path())
        .set('Cookie', sharedCookie)
        .expect(500);
      expect(await stats()).toEqual({ events: 0, views: '0' });
      await request(app.getHttpServer())
        .post(path())
        .set('Cookie', sharedCookie)
        .expect(200);
      expect(await stats()).toEqual({ events: 1, views: '1' });
    });
  },
);
