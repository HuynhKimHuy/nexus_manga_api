import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi, type MockInstance } from 'vitest';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';
import { testAuthorization } from './helpers/test-authorization.js';
import { Mangas } from '../src/modules/mangas/entities/mangas.entity.js';
import { Chapters } from '../src/modules/chapters/entities/chapters.entity.js';
import { User, UserRole } from '../src/modules/users/entities/user.entity.js';
import { R2StorageService } from '../src/modules/storage/r2-storage-service.js';
import { ChapterRepo } from '../src/modules/chapters/repositories/chapters.repo.js';
import { MangaRepo } from '../src/modules/mangas/repositories/mangas.repo.js';
import { ChapterPagesRepo } from '../src/modules/chapters/repositories/chapter-pages.repo.js';

describe.skipIf(!postgresTestsEnabled)(
  'Manga deletion and chapter multipart creation (PostgreSQL 18)',
  () => {
    let app: INestApplication<App>;
    let db: DataSource;
    let admin: User;
    let authorization: string;
    let manga: Mangas;
    let storage: R2StorageService;
    let upload: MockInstance<R2StorageService['uploadObject']>;
    let removeObject: MockInstance<R2StorageService['deleteObject']>;
    const ids: string[] = [];
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    const base = () => `/api/v1/mangas/${manga.id}`;
    const updatedAt = async () => {
      const response = await request(app.getHttpServer())
        .get(base())
        .expect(200);
      return new Date(response.body.data.updatedAt as string).toISOString();
    };
    const create = (number = '1') =>
      request(app.getHttpServer())
        .post(`${base()}/chapters`)
        .set('Authorization', authorization)
        .field('number', number)
        .field('title', ' Chapter title ')
        .attach('images', png, '010.png')
        .attach('images', png, '002.png');

    beforeAll(async () => {
      app = await createPostgresTestApp();
      db = app.get(DataSource);
      storage = app.get(R2StorageService);
      const users = db.getRepository(User);
      admin = await users.save(
        users.create({
          email: `qa-lifecycle-${randomUUID()}@example.com`,
          role: UserRole.ADMIN,
        }),
      );
      authorization = await testAuthorization(app, admin.id);
    });
    beforeEach(async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      upload = vi
        .spyOn(storage, 'uploadObject')
        .mockImplementation(async (key) => storage.getPublicUrl(key));
      removeObject = vi
        .spyOn(storage, 'deleteObject')
        .mockResolvedValue(undefined);
      const mangas = db.getRepository(Mangas);
      manga = await mangas.save(
        mangas.create({
          title: 'Lifecycle',
          slug: `qa-lifecycle-${randomUUID()}`,
          updatedAt: new Date('2000-01-01T00:00:00.000Z'),
        }),
      );
      ids.push(manga.id);
    });
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      try {
        if (db && ids.length)
          await db.transaction(async (manager) => {
            await manager.query(
              'DELETE FROM tbl_chapter_pages WHERE chapter_id IN (SELECT id FROM tbl_chapters WHERE manga_id = ANY($1::uuid[]))',
              [ids],
            );
            await manager.query(
              'DELETE FROM tbl_chapters WHERE manga_id = ANY($1::uuid[])',
              [ids],
            );
            await manager.query(
              'DELETE FROM tbl_mangas WHERE id = ANY($1::uuid[])',
              [ids],
            );
          });
        if (admin) await db.getRepository(User).delete(admin.id);
      } finally {
        await app?.close();
      }
    });

    it('creates a published chapter and ready pages from a single multipart request', async () => {
      const response = await create('1.5').expect(201);
      expect(response.body.data).toMatchObject({
        number: '1.5',
        title: 'Chapter title',
        status: 'published',
      });
      const pages = await request(app.getHttpServer())
        .get(`${base()}/chapters/${response.body.data.id}/pages`)
        .expect(200);
      expect(
        pages.body.data.map((p: { pageNumber: number }) => p.pageNumber),
      ).toEqual([1, 2]);
      expect(
        pages.body.data.every((p: { url: string }) => p.url.startsWith('http')),
      ).toBe(true);
      expect(Date.parse(await updatedAt())).toBeGreaterThan(
        manga.updatedAt.getTime(),
      );
    });
    it('records concurrent chapter publications on the parent manga', async () => {
      await Promise.all([create('1').expect(201), create('2').expect(201)]);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(2);
      expect(Date.parse(await updatedAt())).toBeGreaterThan(
        manga.updatedAt.getTime(),
      );
    });
    it('refreshes the manga when a draft is published, but not when editing an already published chapter', async () => {
      const created = await create().expect(201);
      const path = `${base()}/chapters/${created.body.data.id}`;
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', authorization)
        .send({ status: 'draft' })
        .expect(200);
      await db.getRepository(Mangas).update(manga.id, {
        updatedAt: manga.updatedAt,
      });
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', authorization)
        .send({ status: 'published' })
        .expect(200);
      const publishedAt = await updatedAt();
      expect(Date.parse(publishedAt)).toBeGreaterThan(
        manga.updatedAt.getTime(),
      );
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', authorization)
        .send({ status: 'published', title: 'Corrected title' })
        .expect(200);
      expect(await updatedAt()).toBe(publishedAt);
    });
    it('does not refresh the manga when a draft without pages cannot be published', async () => {
      const chapter = await db.getRepository(Chapters).save({
        mangaId: manga.id,
        number: '1',
        status: 'draft',
      });
      await request(app.getHttpServer())
        .patch(`${base()}/chapters/${chapter.id}`)
        .set('Authorization', authorization)
        .send({ status: 'published' })
        .expect(400);
      expect(await updatedAt()).toBe(manga.updatedAt.toISOString());
    });
    it('rejects missing images and draft creation without creating any chapter', async () => {
      await request(app.getHttpServer())
        .post(`${base()}/chapters`)
        .set('Authorization', authorization)
        .send({ number: '1' })
        .expect(400);
      await request(app.getHttpServer())
        .post(`${base()}/chapters`)
        .set('Authorization', authorization)
        .field('number', '1')
        .field('status', 'draft')
        .attach('images', png, '1.png')
        .expect(400);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(0);
      expect(upload).not.toHaveBeenCalled();
    });
    it('hides draft chapters and pages from anonymous callers and readers while allowing admins', async () => {
      const created = await create().expect(201);
      const chapterId = created.body.data.id as string;
      const path = `${base()}/chapters/${chapterId}`;
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', authorization)
        .send({ status: 'draft' })
        .expect(200);
      const reader = await db.getRepository(User).save({
        email: `qa-reader-${randomUUID()}@example.com`,
        role: UserRole.USER,
      });
      try {
        const readerAuth = await testAuthorization(app, reader.id);
        for (const token of [undefined, readerAuth]) {
          const get = (url: string) => {
            const req = request(app.getHttpServer()).get(url);
            return token ? req.set('Authorization', token) : req;
          };
          for (const suffix of ['', '?status=draft']) {
            const list = await get(`${base()}/chapters${suffix}`).expect(200);
            expect(list.body.data).toEqual([]);
            expect(list.body.meta.total).toBe(0);
          }
          await get(path).expect(404);
          await get(`${path}/pages`).expect(404);
        }
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', authorization)
          .expect(200);
        const list = await request(app.getHttpServer())
          .get(`${base()}/chapters?status=draft`)
          .set('Authorization', authorization)
          .expect(200);
        expect(list.body.data.map((chapter: Chapters) => chapter.id)).toEqual([
          chapterId,
        ]);
        const pages = await request(app.getHttpServer())
          .get(`${path}/pages`)
          .set('Authorization', authorization)
          .expect(200);
        expect(pages.body.data).toHaveLength(2);
        await request(app.getHttpServer())
          .patch(path)
          .set('Authorization', authorization)
          .send({ status: 'published' })
          .expect(200);
        await request(app.getHttpServer()).get(path).expect(200);
        await request(app.getHttpServer()).get(`${path}/pages`).expect(200);
      } finally {
        await db.getRepository(User).delete(reader.id);
      }
    });

    it('retains page images when the commit succeeds but its response is lost', async () => {
      const created = await create().expect(201);
      const path = `${base()}/chapters/${created.body.data.id}`;
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', authorization)
        .send({ status: 'draft' })
        .expect(200);
      const pagesRepo = app.get(ChapterPagesRepo);
      const save = pagesRepo.saveBatch.bind(pagesRepo);
      vi.spyOn(pagesRepo, 'saveBatch').mockImplementationOnce(
        async (...args) => {
          await save(...args);
          throw new Error('Connection lost after COMMIT');
        },
      );
      await request(app.getHttpServer())
        .post(`${path}/pages/3`)
        .set('Authorization', authorization)
        .attach('image', png, '3.png')
        .expect(500);
      expect(removeObject).not.toHaveBeenCalled();
      const pages = await request(app.getHttpServer())
        .get(`${path}/pages`)
        .set('Authorization', authorization)
        .expect(200);
      expect(pages.body.data).toHaveLength(3);
    });
    it('rejects duplicate chapter numbers before uploading more images', async () => {
      await create('1').expect(201);
      await create('1.00').expect(409);
      expect(upload).toHaveBeenCalledTimes(2);
    });
    it('does not create a chapter when the second upload fails', async () => {
      vi.spyOn(storage, 'uploadObject')
        .mockResolvedValueOnce('https://images.example.com/first')
        .mockRejectedValueOnce(new Error('R2 unavailable'));
      await create().expect(500);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(0);
      expect(removeObject).toHaveBeenCalledTimes(2);
      expect(await updatedAt()).toBe(manga.updatedAt.toISOString());
    });
    it('rolls back the chapter and first page when PostgreSQL rejects the second page', async () => {
      const repository = app.get(ChapterRepo);
      const original = repository.createWithPages.bind(repository);
      const save = vi
        .spyOn(repository, 'createWithPages')
        .mockImplementation((dto, id, pages) =>
          original(
            dto,
            id,
            pages.map((p, i) => (i === 1 ? { ...p, sizeBytes: 0 } : p)),
          ),
        );
      await create().expect(500);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(0);
      const pages = await db.query(
        'SELECT id FROM tbl_chapter_pages WHERE chapter_id = ANY($1::uuid[])',
        [save.mock.calls.map((call) => call[1])],
      );
      expect(pages).toHaveLength(0);
      expect(removeObject).not.toHaveBeenCalled();
      expect(await updatedAt()).toBe(manga.updatedAt.toISOString());
    });
    it('deletes manga, all chapters/pages, and their R2 objects through the admin API', async () => {
      const first = await create('1').expect(201);
      await create('2').expect(201);
      const keys: { object_key: string }[] = await db.query(
        'SELECT object_key FROM tbl_chapter_pages WHERE chapter_id IN (SELECT id FROM tbl_chapters WHERE manga_id = $1)',
        [manga.id],
      );
      expect(keys).toHaveLength(4);
      await request(app.getHttpServer())
        .delete(base())
        .set('Authorization', authorization)
        .expect(204);
      expect(
        await db.getRepository(Mangas).findOneBy({ id: manga.id }),
      ).toBeNull();
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(0);
      expect(
        await db.query(
          'SELECT id FROM tbl_chapter_pages WHERE object_key = ANY($1::text[])',
          [keys.map((p) => p.object_key)],
        ),
      ).toHaveLength(0);
      for (const page of keys)
        expect(removeObject).toHaveBeenCalledWith(page.object_key);
      await request(app.getHttpServer())
        .get(`${base()}/chapters/${first.body.data.id}/pages`)
        .expect(404);
      await request(app.getHttpServer())
        .delete(base())
        .set('Authorization', authorization)
        .expect(404);
    });
    it('rolls back deletion of chapters/pages if deleting the manga fails, retaining R2 objects', async () => {
      await create().expect(201);
      vi.spyOn(app.get(MangaRepo), 'transaction').mockImplementation((work) =>
        db.transaction(async (manager) => {
          vi.spyOn(manager, 'delete').mockImplementation(async () => {
            await manager.query('SELECT * FROM missing_lifecycle_test_table');
            throw new Error('unreachable');
          });
          return work(manager);
        }),
      );
      await request(app.getHttpServer())
        .delete(base())
        .set('Authorization', authorization)
        .expect(500);
      expect(
        await db.getRepository(Mangas).findOneBy({ id: manga.id }),
      ).not.toBeNull();
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: manga.id }),
      ).toBe(1);
      expect(
        await db.query(
          'SELECT id FROM tbl_chapter_pages WHERE chapter_id IN (SELECT id FROM tbl_chapters WHERE manga_id = $1)',
          [manga.id],
        ),
      ).toHaveLength(2);
      expect(removeObject).not.toHaveBeenCalled();
    });
    it('deletes an individual chapter together with its pages', async () => {
      const chapter = await create().expect(201);
      await request(app.getHttpServer())
        .delete(`${base()}/chapters/${chapter.body.data.id}`)
        .set('Authorization', authorization)
        .expect(204);
      expect(
        await db.query(
          'SELECT id FROM tbl_chapter_pages WHERE chapter_id = $1',
          [chapter.body.data.id],
        ),
      ).toHaveLength(0);
      expect(removeObject).toHaveBeenCalledTimes(2);
      expect(
        await db.getRepository(Mangas).findOneBy({ id: manga.id }),
      ).not.toBeNull();
    });
  },
);
