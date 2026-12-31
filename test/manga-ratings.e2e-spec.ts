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
import {
  User,
  UserRole,
  UserStatus,
} from '../src/modules/users/entities/user.entity.js';
import { MangaRatingEntity } from '../src/modules/ratings/entities/manga-rating-entity.js';
import { MangaRatingRepo } from '../src/modules/ratings/repositories/manga-ratings.repo.js';

describe.skipIf(!postgresTestsEnabled)(
  'Manga ratings HTTP + PostgreSQL',
  () => {
    let app: INestApplication<App>;
    let db: DataSource;
    let manga: Mangas;
    let users: User[] = [];
    let tokens: string[];
    const path = () => `/api/v1/mangas/${manga.id}/ratings`;
    const vote = (score: number, account = 0, url = path()) =>
      request(app.getHttpServer())
        .put(`${url}/me`)
        .set('Authorization', tokens[account])
        .send({ score });
    const stats = async () => {
      const response = await request(app.getHttpServer())
        .get(path())
        .expect(200);
      return response.body.data as {
        averageScore: number | null;
        ratingCount: number;
      };
    };
    const storedManga = () =>
      db.getRepository(Mangas).findOneByOrFail({ id: manga.id });

    beforeAll(async () => {
      app = await createPostgresTestApp();
      await app.listen(0, '127.0.0.1');
      db = app.get(DataSource);
      users = await db.getRepository(User).save(
        Array.from({ length: 8 }, () => ({
          email: `qa-ratings-${randomUUID()}@example.com`,
          role: UserRole.USER,
        })),
      );
      tokens = await Promise.all(
        users.map((user) => testAuthorization(app, user.id)),
      );
    });

    beforeEach(async () => {
      manga = await db.getRepository(Mangas).save({
        title: 'Ratings test',
        slug: `qa-ratings-${randomUUID()}`,
        updatedAt: new Date('2000-01-01T00:00:00.000Z'),
      });
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      if (db && manga) await db.getRepository(Mangas).delete(manga.id);
    });

    afterAll(async () => {
      try {
        if (users.length)
          await db.getRepository(User).delete(users.map((user) => user.id));
      } finally {
        await app?.close();
      }
    });

    it('returns an empty public summary and an uncached personal score before voting', async () => {
      expect(await stats()).toEqual({ averageScore: null, ratingCount: 0 });
      const response = await request(app.getHttpServer())
        .get(`${path()}/me`)
        .set('Authorization', tokens[0])
        .expect(200);
      expect(response.body.data).toEqual({ myScore: null });
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('creates, replaces and repeats one account vote without increasing its count', async () => {
      for (const score of [1, 5, 5]) {
        const response = await vote(score).expect(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.body.data).toEqual({
          averageScore: score,
          ratingCount: 1,
          myScore: score,
        });
        expect(await stats()).toEqual({ averageScore: score, ratingCount: 1 });
        expect((await storedManga()).rating).toBe(score.toFixed(2));
        expect((await storedManga()).updatedAt).toEqual(manga.updatedAt);
      }
      expect(
        await db
          .getRepository(MangaRatingEntity)
          .countBy({ mangaId: manga.id }),
      ).toBe(1);
      const response = await request(app.getHttpServer())
        .get(`${path()}/me`)
        .set('Authorization', tokens[0])
        .expect(200);
      expect(response.body.data).toEqual({ myScore: 5 });
      const other = await request(app.getHttpServer())
        .get(`${path()}/me`)
        .set('Authorization', tokens[1])
        .expect(200);
      expect(other.body.data).toEqual({ myScore: null });
    });

    it('computes rounded statistics across accounts and after a changed vote', async () => {
      await vote(1, 0).expect(200);
      await vote(4, 1).expect(200);
      await vote(5, 2).expect(200);
      expect(await stats()).toEqual({ averageScore: 3.33, ratingCount: 3 });
      expect((await storedManga()).rating).toBe('3.33');
      await vote(4, 0).expect(200);
      expect(await stats()).toEqual({ averageScore: 4.33, ratingCount: 3 });
      expect((await storedManga()).rating).toBe('4.33');
    });

    it.each([
      {},
      { score: 0 },
      { score: 6 },
      { score: 1.5 },
      { score: '5' },
      { score: 3, userId: randomUUID() },
    ])(
      'rejects invalid input without persisting any vote: %j',
      async (body) => {
        const response = await request(app.getHttpServer())
          .put(`${path()}/me`)
          .set('Authorization', tokens[0])
          .send(body)
          .expect(400);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(await stats()).toEqual({ averageScore: null, ratingCount: 0 });
        expect((await storedManga()).rating).toBe('0.00');
      },
    );

    it.each(['get', 'put'] as const)(
      'requires an active authenticated account for %s /me and never caches errors',
      async (method) => {
        for (const token of [undefined, 'Bearer invalid']) {
          const req = request(app.getHttpServer())[method](`${path()}/me`);
          if (token) req.set('Authorization', token);
          const response = await req.send({ score: 4 }).expect(401);
          expect(response.headers['cache-control']).toBe('no-store');
        }
        await db
          .getRepository(User)
          .update(users[0].id, { status: UserStatus.BANNED });
        try {
          const response = await request(app.getHttpServer())
            [method](`${path()}/me`)
            .set('Authorization', tokens[0])
            .send({ score: 4 })
            .expect(403);
          expect(response.headers['cache-control']).toBe('no-store');
        } finally {
          await db
            .getRepository(User)
            .update(users[0].id, { status: UserStatus.ACTIVE });
        }
        expect(await stats()).toEqual({ averageScore: null, ratingCount: 0 });
      },
    );

    it('returns MANGA_NOT_FOUND on all three routes', async () => {
      const missing = `/api/v1/mangas/${randomUUID()}/ratings`;
      for (const [method, url] of [
        ['get', missing],
        ['get', `${missing}/me`],
        ['put', `${missing}/me`],
      ] as const) {
        const response = await request(app.getHttpServer())
          [method](url)
          .set('Authorization', tokens[0])
          .send({ score: 4 })
          .expect(404);
        expect(response.body.error.code).toBe('MANGA_NOT_FOUND');
      }
    });

    it('validates malformed UUIDs on every route', async () => {
      const invalid = '/api/v1/mangas/invalid/ratings';
      await request(app.getHttpServer()).get(invalid).expect(400);
      await request(app.getHttpServer())
        .get(`${invalid}/me`)
        .set('Authorization', tokens[0])
        .expect(400);
      await vote(4, 0, invalid).expect(400);
      expect(await stats()).toEqual({ averageScore: null, ratingCount: 0 });
    });

    it('serializes simultaneous votes by one account including uppercase manga UUIDs', async () => {
      const scores = [1, 5, 2, 4, 3, 1, 5, 4, 2, 5, 3, 4];
      await Promise.all(
        scores.map((score, index) =>
          vote(
            score,
            0,
            index % 2
              ? path().replace(manga.id, manga.id.toUpperCase())
              : path(),
          ).expect(200),
        ),
      );
      const rows = await db
        .getRepository(MangaRatingEntity)
        .findBy({ mangaId: manga.id });
      expect(rows).toHaveLength(1);
      expect(rows[0].userId).toBe(users[0].id);
      expect(await stats()).toEqual({
        averageScore: rows[0].score,
        ratingCount: 1,
      });
      expect((await storedManga()).rating).toBe(rows[0].score.toFixed(2));
    });

    it('preserves all votes and the stored average across concurrent accounts and replacements', async () => {
      const scores = [1, 2, 3, 4, 5, 1, 2, 5];
      await Promise.all(
        scores.map((score, index) => vote(score, index).expect(200)),
      );
      const average = (values: number[]) =>
        Number(
          (
            values.reduce((sum, score) => sum + score, 0) / values.length
          ).toFixed(2),
        );
      expect(await stats()).toEqual({
        averageScore: average(scores),
        ratingCount: scores.length,
      });
      expect((await storedManga()).rating).toBe(average(scores).toFixed(2));
      const replacements = scores.map((score) => 6 - score);
      await Promise.all(
        replacements.map((score, index) => vote(score, index).expect(200)),
      );
      expect(await stats()).toEqual({
        averageScore: average(replacements),
        ratingCount: scores.length,
      });
      expect((await storedManga()).rating).toBe(
        average(replacements).toFixed(2),
      );
      expect(
        await db
          .getRepository(MangaRatingEntity)
          .countBy({ mangaId: manga.id }),
      ).toBe(scores.length);
    });

    it('rolls back the vote and manga aggregate when a write fails', async () => {
      await vote(2).expect(200);
      const repo = app.get(MangaRatingRepo);
      const update = repo.updateMangaRating.bind(repo);
      vi.spyOn(repo, 'updateMangaRating').mockImplementationOnce(
        async (...args) => {
          await update(...args);
          throw new Error('Simulated failure after rating update');
        },
      );
      await vote(5).expect(500);
      expect(await stats()).toEqual({ averageScore: 2, ratingCount: 1 });
      expect((await storedManga()).rating).toBe('2.00');
      expect(
        (
          await db
            .getRepository(MangaRatingEntity)
            .findOneByOrFail({ mangaId: manga.id, userId: users[0].id })
        ).score,
      ).toBe(2);
      await vote(5).expect(200);
    });
  },
);
