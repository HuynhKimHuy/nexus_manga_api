import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { DataSource, Like, type Repository } from 'typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';
import { testAuthorization } from './helpers/test-authorization.js';
import { User, UserRole } from '../src/modules/users/entities/user.entity.js';
import { Mangas } from '../src/modules/mangas/entities/mangas.entity.js';
import { Genre } from '../src/modules/genres/entities/genre.entity.js';
import { COMIC_TYPES } from '../src/modules/mangas/types/comic-type.js';
import { CreateMangas1792901379760 } from '../src/database/migrations/1792901379760-CreateMangas.js';
import { AddComicType1797166900000 } from '../src/database/migrations/1797166900000-AddComicType.js';

describe.skipIf(!postgresTestsEnabled)('Comic types (PostgreSQL)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let mangas: Repository<Mangas>;
  let admin: User;
  let authorization: string;
  const prefix = `types-${randomUUID()}-`;

  beforeAll(async () => {
    app = await createPostgresTestApp();
    db = app.get(DataSource);
    mangas = db.getRepository(Mangas);
    admin = await db
      .getRepository(User)
      .save({ email: `${prefix}admin@example.com`, role: UserRole.ADMIN });
    authorization = await testAuthorization(app, admin.id);
  }, 30000);
  afterEach(async () => {
    await mangas?.delete({ slug: Like(`${prefix}%`) });
    await db?.getRepository(Genre).delete({ slug: Like(`${prefix}%`) });
  });
  afterAll(async () => {
    if (admin) await db.getRepository(User).delete(admin.id);
    await app?.close();
  });

  it('returns public display options in the standard response envelope', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/mangas/comic-types')
      .expect(200);
    expect(response.body.success).toBe(true);
    expect(response.body.meta).toBeNull();
    expect(
      response.body.data.map((option: { value: string }) => option.value),
    ).toEqual([...COMIC_TYPES]);
    expect(response.body.data).toContainEqual({
      value: 'manhua',
      label: 'Manhua',
    });
  });

  it('defaults to unknown and preserves the type on unrelated edits', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .send({ title: 'Existing client', slug: `${prefix}default` })
      .expect(201);
    expect(created.body.data.comicType).toBe('unknown');
    const id = created.body.data.id;
    await request(app.getHttpServer())
      .patch(`/api/v1/mangas/${id}`)
      .set('Authorization', authorization)
      .send({ comicType: 'manhwa' })
      .expect(200);
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/mangas/${id}`)
      .set('Authorization', authorization)
      .send({ title: 'New title' })
      .expect(200);
    expect(updated.body.data.comicType).toBe('manhwa');
    expect(
      (
        await request(app.getHttpServer())
          .get(`/api/v1/mangas/${id}`)
          .expect(200)
      ).body.data.comicType,
    ).toBe('manhwa');
  });

  it.each(COMIC_TYPES)('creates and returns %s', async (comicType) => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .send({ title: 'Classified', slug: `${prefix}${comicType}`, comicType })
      .expect(201);
    expect(response.body.data.comicType).toBe(comicType);
  });

  it('combines type, genre, status and search before counting and paginating', async () => {
    const genre = await db
      .getRepository(Genre)
      .save({ name: 'Action', slug: `${prefix}action` });
    await mangas.save(
      ['manhwa', 'manhwa', 'manga', 'unknown'].map((comicType, index) =>
        mangas.create({
          title: `${prefix}Adventure`,
          slug: `${prefix}${index}`,
          comicType: comicType as Mangas['comicType'],
          status: 'ongoing',
          genres: [genre],
        }),
      ),
    );
    const query = {
      comicType: 'manhwa',
      genre: genre.slug,
      search: `${prefix}Adventure`,
      status: 'ongoing',
      limit: 1,
      page: 1,
    };
    const first = await request(app.getHttpServer())
      .get('/api/v1/mangas')
      .query(query)
      .expect(200);
    expect(first.body.meta).toMatchObject({ total: 2, totalPages: 2 });
    expect(first.body.data).toHaveLength(1);
    expect(first.body.data[0].comicType).toBe('manhwa');
    const second = await request(app.getHttpServer())
      .get('/api/v1/mangas')
      .query({ ...query, page: 2 })
      .expect(200);
    expect(second.body.data[0].id).not.toBe(first.body.data[0].id);
    expect(second.body.data[0].comicType).toBe('manhwa');
    const empty = await request(app.getHttpServer())
      .get('/api/v1/mangas')
      .query({ ...query, comicType: 'comic' })
      .expect(200);
    expect(empty.body.meta.total).toBe(0);
    expect(empty.body.data).toEqual([]);
  });

  it('rejects unknown type filters and invalid writes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/mangas?comicType=webtoon')
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/mangas')
      .set('Authorization', authorization)
      .send({ title: 'Bad', slug: `${prefix}bad`, comicType: 'webtoon' })
      .expect(400);
  });

  it('migrates existing rows to unknown, enforces the check and rolls back cleanly', async () => {
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const schema = `types_${randomUUID().replaceAll('-', '')}`;
      await runner.query(`CREATE SCHEMA "${schema}"`);
      await runner.query(`SET LOCAL search_path TO "${schema}"`);
      await new CreateMangas1792901379760().up(runner);
      await runner.query(
        "INSERT INTO tbl_mangas(title, slug) VALUES ('Existing', 'existing')",
      );
      const migration = new AddComicType1797166900000();
      await migration.up(runner);
      expect(
        await runner.query('SELECT title, comic_type FROM tbl_mangas'),
      ).toEqual([{ title: 'Existing', comic_type: 'unknown' }]);
      await runner.query('SAVEPOINT invalid_type');
      await expect(
        runner.query("UPDATE tbl_mangas SET comic_type = 'webtoon'"),
      ).rejects.toMatchObject({ driverError: { code: '23514' } });
      await runner.query('ROLLBACK TO SAVEPOINT invalid_type');
      await runner.query('SAVEPOINT null_type');
      await expect(
        runner.query('UPDATE tbl_mangas SET comic_type = NULL'),
      ).rejects.toMatchObject({ driverError: { code: '23502' } });
      await runner.query('ROLLBACK TO SAVEPOINT null_type');
      expect(
        await runner.query(
          "SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'idx_mangas_comic_type'",
        ),
      ).toHaveLength(1);
      await migration.down(runner);
      expect(await runner.query('SELECT title FROM tbl_mangas')).toEqual([
        { title: 'Existing' },
      ]);
      await migration.up(runner);
      expect(await runner.query('SELECT comic_type FROM tbl_mangas')).toEqual([
        { comic_type: 'unknown' },
      ]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
