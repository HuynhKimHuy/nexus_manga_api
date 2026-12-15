import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource, Like, QueryFailedError, type Repository } from 'typeorm';
import { vi } from 'vitest';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';
import { testAuthorization } from './helpers/test-authorization.js';
import { User, UserRole } from '../src/modules/users/entities/user.entity.js';
import { Genre } from '../src/modules/genres/entities/genre.entity.js';
import { GenreRepository } from '../src/modules/genres/repositories/genre.repo.js';
import { Mangas } from '../src/modules/mangas/entities/mangas.entity.js';
import { MangaService } from '../src/modules/mangas/services/mangas.service.js';
import { CreateMangas1792901379760 } from '../src/database/migrations/1792901379760-CreateMangas.js';
import { AddMangaFeature1796959645979 } from '../src/database/migrations/1796959645979-AddMangaFeature.js';
import { CreateTableGenres1796959879991 } from '../src/database/migrations/1796959879991-CreateTableGenres.js';
import { CompleteGenres1796959879992 } from '../src/database/migrations/1796959879992-CompleteGenres.js';

describe.skipIf(!postgresTestsEnabled)(
  'Genres and featured manga (PostgreSQL 18)',
  () => {
    let app: INestApplication<App>;
    let db: DataSource;
    let mangas: Repository<Mangas>;
    let genres: Repository<Genre>;
    let admin: User;
    let reader: User;
    let authorization: string;
    let readerAuthorization: string;
    let action: Genre;
    let comedy: Genre;
    const prefix = `genres-${randomUUID()}-`;
    const mangaDto = (slug: string) => ({
      title: 'Adventure',
      slug: `${prefix}${slug}`,
    });
    const createManga = (slug: string, extra = {}) =>
      request(app.getHttpServer())
        .post('/api/v1/mangas')
        .set('Authorization', authorization)
        .send({ ...mangaDto(slug), ...extra });

    beforeAll(async () => {
      app = await createPostgresTestApp();
      db = app.get(DataSource);
      mangas = db.getRepository(Mangas);
      genres = db.getRepository(Genre);
      const users = db.getRepository(User);
      admin = await users.save(
        users.create({
          email: `${prefix}admin@example.com`,
          role: UserRole.ADMIN,
        }),
      );
      reader = await users.save(
        users.create({
          email: `${prefix}reader@example.com`,
          role: UserRole.USER,
        }),
      );
      authorization = await testAuthorization(app, admin.id);
      readerAuthorization = await testAuthorization(app, reader.id);
    }, 30000);
    beforeEach(async () => {
      action = await genres.save(
        genres.create({ name: 'Action', slug: `${prefix}action` }),
      );
      comedy = await genres.save(
        genres.create({ name: 'Comedy', slug: `${prefix}comedy` }),
      );
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      await mangas?.delete({ slug: Like(`${prefix}%`) });
      await genres?.delete({ slug: Like(`${prefix}%`) });
    });
    afterAll(async () => {
      if (admin) await db.getRepository(User).delete(admin.id);
      if (reader) await db.getRepository(User).delete(reader.id);
      await app?.close();
    });

    it('creates, lists, updates and deletes genres using the API convention', async () => {
      const dto = {
        name: ' Fantasy ',
        slug: `${prefix}fantasy`,
        description: 'Magic',
      };
      const created = await request(app.getHttpServer())
        .post('/api/v1/genres')
        .set('Authorization', authorization)
        .send(dto)
        .expect(201);
      expect(created.body).toMatchObject({
        success: true,
        data: {
          name: 'Fantasy',
          slug: dto.slug,
          description: 'Magic',
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      });
      const list = await request(app.getHttpServer())
        .get('/api/v1/genres')
        .expect(200);
      expect(list.body.data).toContainEqual(
        expect.objectContaining({ id: created.body.data.id }),
      );
      await request(app.getHttpServer())
        .patch(`/api/v1/genres/${created.body.data.id}`)
        .set('Authorization', authorization)
        .send({ name: 'New', description: null })
        .expect(200);
      expect(
        await genres.findOneByOrFail({ id: created.body.data.id }),
      ).toMatchObject({ name: 'New', description: null });
      await request(app.getHttpServer())
        .delete(`/api/v1/genres/${created.body.data.id}`)
        .set('Authorization', authorization)
        .expect(204);
    });
    it.each([
      { name: ' ', slug: 'valid' },
      { name: 'x'.repeat(101), slug: 'valid' },
      { name: 'Action', slug: 'Action' },
      { name: 'Action', slug: 'invalid--slug' },
      { name: 'Action', slug: '' },
      { name: 'Action', slug: 'valid', description: 123 },
      { name: 'Action', slug: 'valid', privileged: true },
    ])('rejects invalid genre bodies %j before writing', async (body) => {
      const before = await genres.countBy({ slug: Like(`${prefix}%`) });
      await request(app.getHttpServer())
        .post('/api/v1/genres')
        .set('Authorization', authorization)
        .send(body)
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/api/v1/genres/${action.id}`)
        .set('Authorization', authorization)
        .send(body)
        .expect(400);
      expect(await genres.countBy({ slug: Like(`${prefix}%`) })).toBe(before);
      expect(await genres.findOneByOrFail({ id: action.id })).toMatchObject({
        name: 'Action',
        slug: action.slug,
      });
    });
    it('rejects empty updates and malformed genre IDs', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/genres/${action.id}`)
        .set('Authorization', authorization)
        .send({})
        .expect(400);
      for (const method of ['patch', 'delete'] as const) {
        await request(app.getHttpServer())
          [method]('/api/v1/genres/invalid')
          .set('Authorization', authorization)
          .send({ name: 'New' })
          .expect(400);
      }
    });
    it('rejects duplicate genre slugs on create and update', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/genres')
        .set('Authorization', authorization)
        .send({ name: 'Duplicate', slug: action.slug })
        .expect(409);
      expect(created.body.error.code).toBe('GENRE_SLUG_ALREADY_EXISTS');
      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/genres/${comedy.id}`)
        .set('Authorization', authorization)
        .send({ slug: action.slug })
        .expect(409);
      expect(updated.body.error.code).toBe('GENRE_SLUG_ALREADY_EXISTS');
    });
    it.each(['patch', 'delete'] as const)(
      'reports missing genre on %s',
      async (method) => {
        const response = await request(app.getHttpServer())
          [method](`/api/v1/genres/${randomUUID()}`)
          .set('Authorization', authorization)
          .send({ name: 'Missing' })
          .expect(404);
        expect(response.body.error.code).toBe('GENRE_NOT_FOUND');
      },
    );
    it('supports many-to-many without duplicate relations, including uppercase UUIDs', async () => {
      const one = await createManga('one', {
        genreIds: [action.id, action.id.toUpperCase(), comedy.id],
      }).expect(201);
      const two = await createManga('two', { genreIds: [action.id] }).expect(
        201,
      );
      expect(one.body.data.genres).toHaveLength(2);
      const links = await db.query(
        'SELECT * FROM tbl_manga_genres WHERE manga_id IN ($1, $2)',
        [one.body.data.id, two.body.data.id],
      );
      expect(links).toHaveLength(3);
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/mangas/${one.body.data.id}`)
        .expect(200);
      expect(
        detail.body.data.genres
          .map((genre: Genre) => genre.id)
          .sort((a: string, b: string) => a.localeCompare(b)),
      ).toEqual(
        [action.id, comedy.id].sort((a: string, b: string) =>
          a.localeCompare(b),
        ),
      );
    });
    it('rejects invalid genre IDs without inserting a manga', async () => {
      const response = await createManga('invalid', {
        genreIds: [action.id, randomUUID()],
      }).expect(404);
      expect(response.body.error.code).toBe('GENRE_NOT_FOUND');
      expect(await mangas.countBy({ slug: `${prefix}invalid` })).toBe(0);
    });
    it('preserves, clears and replaces genres on update', async () => {
      const created = await createManga('update', {
        genreIds: [action.id, comedy.id],
      }).expect(201);
      const patch = (body: object) =>
        request(app.getHttpServer())
          .patch(`/api/v1/mangas/${created.body.data.id}`)
          .set('Authorization', authorization)
          .send(body);
      const preserved = await patch({
        title: 'Updated',
        isFeatured: true,
      }).expect(200);
      expect(preserved.body.data.genres).toHaveLength(2);
      expect(preserved.body.data.isFeatured).toBe(true);
      const replaced = await patch({ genreIds: [comedy.id] }).expect(200);
      expect(replaced.body.data.genres.map((g: Genre) => g.id)).toEqual([
        comedy.id,
      ]);
      const cleared = await patch({ genreIds: [] }).expect(200);
      expect(cleared.body.data.genres).toEqual([]);
      const invalid = await patch({
        title: 'Must not persist',
        genreIds: [randomUUID()],
      }).expect(404);
      expect(invalid.body.error.code).toBe('GENRE_NOT_FOUND');
      expect(
        (await mangas.findOneByOrFail({ id: created.body.data.id })).title,
      ).toBe('Updated');
    });
    it('rolls back scalar changes and relations when FK insertion fails', async () => {
      const created = await createManga('rollback', {
        genreIds: [action.id],
      }).expect(201);
      const missing = Object.assign(new Genre(), { id: randomUUID() });
      vi.spyOn(app.get(GenreRepository), 'findByIds').mockResolvedValue([
        missing,
      ]);
      await expect(
        app.get(MangaService).updateById(created.body.data.id, {
          title: 'Must roll back',
          isFeatured: true,
          genreIds: [missing.id],
        }),
      ).rejects.toBeInstanceOf(QueryFailedError);
      const persisted = await mangas.findOneOrFail({
        where: { id: created.body.data.id },
        relations: { genres: true },
      });
      expect(persisted).toMatchObject({
        title: 'Adventure',
        isFeatured: false,
      });
      expect(persisted.genres.map((g) => g.id)).toEqual([action.id]);
      await expect(
        app.get(MangaService).createManga({
          ...mangaDto('rollback-create'),
          genreIds: [missing.id],
        }),
      ).rejects.toBeInstanceOf(QueryFailedError);
      expect(await mangas.countBy({ slug: `${prefix}rollback-create` })).toBe(
        0,
      );
    });
    it('deletes a genre and only its junction rows', async () => {
      const created = await createManga('delete', {
        genreIds: [action.id, comedy.id],
      }).expect(201);
      await request(app.getHttpServer())
        .delete(`/api/v1/genres/${action.id}`)
        .set('Authorization', authorization)
        .expect(204);
      const persisted = await mangas.findOneOrFail({
        where: { id: created.body.data.id },
        relations: { genres: true },
      });
      expect(persisted.genres.map((g) => g.id)).toEqual([comedy.id]);
    });
    it('combines genre, search, status and stable pagination with full genres and exact totals', async () => {
      const one = await createManga('filter-one', {
        genreIds: [action.id, comedy.id],
        status: 'completed',
      }).expect(201);
      const two = await createManga('filter-two', {
        genreIds: [action.id],
        status: 'completed',
      }).expect(201);
      await createManga('filter-status', {
        genreIds: [action.id],
        status: 'ongoing',
      }).expect(201);
      await createManga('filter-search', {
        genreIds: [action.id],
        status: 'completed',
        title: 'Excluded',
      }).expect(201);
      await createManga('filter-genre', {
        genreIds: [comedy.id],
        status: 'completed',
      }).expect(201);
      await mangas.update([one.body.data.id, two.body.data.id], {
        createdAt: new Date('2026-01-01T00:00:00Z'),
      });
      const query = {
        genre: action.slug,
        search: 'adVENTure',
        status: 'completed',
        limit: 1,
      };
      const first = await request(app.getHttpServer())
        .get('/api/v1/mangas/paginated')
        .query({ ...query, page: 1 })
        .expect(200);
      const second = await request(app.getHttpServer())
        .get('/api/v1/mangas/paginated')
        .query({ ...query, page: 2 })
        .expect(200);
      expect(first.body.meta).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(second.body.meta.total).toBe(2);
      expect([first.body.data[0].id, second.body.data[0].id]).toEqual(
        [one.body.data.id, two.body.data.id]
          .sort((a: string, b: string) => a.localeCompare(b))
          .reverse(),
      );
      const withBoth = [first, second].find(
        (response) => response.body.data[0].id === one.body.data.id,
      )!;
      expect(withBoth.body.data[0].genres).toHaveLength(2);
      const legacy = await request(app.getHttpServer())
        .get('/api/v1/mangas')
        .query({ ...query, limit: 10 })
        .expect(200);
      expect(legacy.body.data).toHaveLength(2);
      const unknown = await request(app.getHttpServer())
        .get('/api/v1/mangas/paginated')
        .query({ genre: `${prefix}missing` })
        .expect(200);
      expect(unknown.body.data).toEqual([]);
      expect(unknown.body.meta.total).toBe(0);
    });
    it('returns empty featured and then only 10 featured in createdAt DESC, id ASC order', async () => {
      // This suite runs only on the dedicated test database; no unrelated featured rows expected.
      const empty = await request(app.getHttpServer())
        .get('/api/v1/mangas/featured')
        .expect(200);
      expect(empty.body.data).toEqual([]);
      const rows: Mangas[] = [];
      for (let index = 0; index < 12; index++) {
        rows.push(
          await mangas.save(
            mangas.create({
              ...mangaDto(`featured-${index}`),
              isFeatured: true,
              createdAt: new Date(
                index < 2 ? '2026-01-02T00:00:00Z' : '2026-01-01T00:00:00Z',
              ),
              genres: [action],
            }),
          ),
        );
      }
      await createManga('not-featured').expect(201);
      const featured = await request(app.getHttpServer())
        .get('/api/v1/mangas/featured')
        .expect(200);
      const expected = rows
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            a.id.localeCompare(b.id),
        )
        .slice(0, 10);
      expect(featured.body.data.map((m: Mangas) => m.id)).toEqual(
        expected.map((m) => m.id),
      );
      expect(
        featured.body.data.every(
          (m: Mangas) => m.isFeatured && m.genres.length === 1,
        ),
      ).toBe(true);
    });
    it.each(['post', 'patch', 'delete'] as const)(
      'protects genre %s with authentication and admin authorization',
      async (method) => {
        const path =
          method === 'post' ? '/api/v1/genres' : `/api/v1/genres/${action.id}`;
        await request(app.getHttpServer())
          [method](path)
          .send({ name: 'New', slug: `${prefix}new` })
          .expect(401);
        await request(app.getHttpServer())
          [method](path)
          .set('Authorization', readerAuthorization)
          .send({ name: 'New', slug: `${prefix}new` })
          .expect(403);
      },
    );
    it('prevents ordinary users from setting isFeatured', async () => {
      const created = await createManga('protected').expect(201);
      await request(app.getHttpServer())
        .patch(`/api/v1/mangas/${created.body.data.id}`)
        .set('Authorization', readerAuthorization)
        .send({ isFeatured: true })
        .expect(403);
      expect(
        (await mangas.findOneByOrFail({ id: created.body.data.id })).isFeatured,
      ).toBe(false);
    });
    it('migrates up/down in an isolated schema while preserving existing rows', async () => {
      const runner = db.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        const schema = `migration_${randomUUID().replaceAll('-', '')}`;
        await runner.query(`CREATE SCHEMA "${schema}"`);
        await runner.query(`SET LOCAL search_path TO "${schema}"`);
        const base = new CreateMangas1792901379760();
        const featured = new AddMangaFeature1796959645979();
        const initialGenres = new CreateTableGenres1796959879991();
        const complete = new CompleteGenres1796959879992();
        await base.up(runner);
        await runner.query(
          "INSERT INTO tbl_mangas(title, slug) VALUES ('Existing', 'existing')",
        );
        await featured.up(runner);
        await initialGenres.up(runner);
        await runner.query(
          "INSERT INTO tbl_genres(name, slug) VALUES ('Action', 'action')",
        );
        await complete.up(runner);
        expect(
          await runner.query('SELECT name, description FROM tbl_genres'),
        ).toEqual([{ name: 'Action', description: null }]);
        expect(
          await runner.query('SELECT is_featured FROM tbl_mangas'),
        ).toEqual([{ is_featured: false }]);
        await runner.query(
          'INSERT INTO tbl_manga_genres(manga_id, genre_id) SELECT m.id, g.id FROM tbl_mangas m CROSS JOIN tbl_genres g',
        );
        await runner.query('DELETE FROM tbl_genres');
        expect(await runner.query('SELECT * FROM tbl_manga_genres')).toEqual(
          [],
        );
        expect(await runner.query('SELECT title FROM tbl_mangas')).toEqual([
          { title: 'Existing' },
        ]);
        const indexes: { indexdef: string }[] = await runner.query(
          "SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'tbl_manga_genres'",
        );
        expect(indexes).toHaveLength(2);
        await complete.down(runner);
        await initialGenres.down(runner);
        await featured.down(runner);
        expect(await runner.query('SELECT title FROM tbl_mangas')).toEqual([
          { title: 'Existing' },
        ]);
        await base.down(runner);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  },
);
