import { testAuthorization } from './helpers/test-authorization.js';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { verify } from 'argon2';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource, Like, QueryFailedError, type Repository } from 'typeorm';
import { vi } from 'vitest';
import { User } from '../src/modules/users/entities/user.entity.js';
import { UserProfile } from '../src/modules/users/entities/user-profile.entity.js';
import { UserService } from '../src/modules/users/services/user.service.js';
import { UserProfileRepo } from '../src/modules/users/repositories/user-profile.repo.js';
import { userResponseSchema } from '../src/modules/users/dto/user-response.dto.js';
import { userProfileResponseSchema } from '../src/modules/users/dto/user-profile-response.dto.js';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';

describe.skipIf(!postgresTestsEnabled)(
  'Account registration then profile completion (PostgreSQL 18)',
  () => {
    let app: INestApplication<App>;
    let database: DataSource;
    let users: Repository<User>;
    let profiles: Repository<UserProfile>;
    const emailPrefix = `qa-${randomUUID()}-`;
    const emailFor = (name: string) => `${emailPrefix}${name}@example.com`;
    const password = '  PasswordABC123  ';

    beforeAll(async () => {
      app = await createPostgresTestApp();
      database = app.get(DataSource);
      users = database.getRepository(User);
      profiles = database.getRepository(UserProfile);
    }, 30000);

    afterEach(async () => {
      vi.restoreAllMocks();
      if (!database?.isInitialized) return;
      await database.query(
        'DELETE FROM tbl_user_profiles WHERE user_id IN (SELECT id FROM tbl_users WHERE email LIKE $1)',
        [`${emailPrefix}%`],
      );
      await users.delete({ email: Like(`${emailPrefix}%`) });
    });

    afterAll(async () => {
      await app?.close();
    });

    it('registers only an account, then completes and updates the profile in separate requests', async () => {
      const email = emailFor('steps');
      const registration = await request(app.getHttpServer())
        .post('/api/v1/users')
        .send({ email: ` ${email.toUpperCase()} `, password })
        .expect(201);
      expect(userResponseSchema.safeParse(registration.body.data).success).toBe(
        true,
      );
      expect(registration.body.data).toMatchObject({
        email,
        role: 'USER',
        status: 'ACTIVE',
        emailVerifiedAt: null,
      });
      expect(registration.body.data).not.toHaveProperty('profile');
      expect(registration.body.data).not.toHaveProperty('passwordHash');
      const id = registration.body.data.id as string;
      expect(await profiles.countBy({ userId: id })).toBe(0);
      const stored = await app.get(UserService).findByEmailWithPassword(email);
      expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
      await expect(verify(stored!.passwordHash!, password)).resolves.toBe(true);
      await request(app.getHttpServer())
        .get(`/api/v1/users/${id}/profile`)
        .expect(404);
      const first = await request(app.getHttpServer())
        .patch(`/api/v1/users/${id}/profile`)
        .set('Authorization', await testAuthorization(app, id))
        .send({
          displayName: ' Nguyễn An ',
          avatarUrl: ' https://example.com/avatar.png ',
          bio: ' Reader ',
        })
        .expect(200);
      expect(userProfileResponseSchema.safeParse(first.body.data).success).toBe(
        true,
      );
      expect(first.body.data).toMatchObject({
        userId: id,
        displayName: 'Nguyễn An',
        bio: 'Reader',
      });
      expect(first.body.data).not.toHaveProperty('email');
      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/users/${id}/profile`)
        .set('Authorization', await testAuthorization(app, id))
        .send({ bio: null })
        .expect(200);
      expect(updated.body.data).toMatchObject({
        displayName: 'Nguyễn An',
        avatarUrl: 'https://example.com/avatar.png',
        bio: null,
      });
      expect(await profiles.countBy({ userId: id })).toBe(1);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/users/${id}`)
            .set('Authorization', await testAuthorization(app, id))
            .expect(200)
        ).body.data,
      ).toEqual(registration.body.data);
      expect(
        (
          await request(app.getHttpServer())
            .get(`/api/v1/users/${id}/profile`)
            .expect(200)
        ).body.data,
      ).toEqual(updated.body.data);
    });

    it('requires displayName for the first profile update while keeping the registered account', async () => {
      const user = await app
        .get(UserService)
        .register({ email: emailFor('first-name'), password });
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/users/${user.id}/profile`)
        .set('Authorization', await testAuthorization(app, user.id))
        .send({ bio: 'Bio' })
        .expect(400);
      expect(response.body.error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ field: 'displayName', message: expect.any(String) }],
      });
      expect(await users.countBy({ id: user.id })).toBe(1);
      expect(await profiles.countBy({ userId: user.id })).toBe(0);
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${user.id}/profile`)
        .set('Authorization', await testAuthorization(app, user.id))
        .send({ displayName: 'An' })
        .expect(200);
    });

    it('rejects profile and privileged fields during registration without creating an account', async () => {
      const email = emailFor('invalid');
      for (const body of [
        { email },
        { email, password, profile: { displayName: 'An' } },
        { email, password, role: 'ADMIN' },
      ]) {
        await request(app.getHttpServer())
          .post('/api/v1/users')
          .send(body)
          .expect(400);
      }
      expect(await users.countBy({ email })).toBe(0);
    });

    it('allows only one concurrent registration for an email and creates no profile', async () => {
      const email = emailFor('concurrent-registration');
      const results = await Promise.allSettled([
        app.get(UserService).register({ email, password }),
        app.get(UserService).register({ email, password }),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const failures = results.filter((result) => result.status === 'rejected');
      expect(failures).toHaveLength(1);
      expect(failures[0].reason).toMatchObject({
        code: 'USER_EMAIL_ALREADY_EXISTS',
        status: 409,
      });
      const user = await users.findOneByOrFail({ email });
      expect(await users.countBy({ email })).toBe(1);
      expect(await profiles.countBy({ userId: user.id })).toBe(0);
    });

    it('serializes concurrent first profile updates without duplicate rows or lost fields', async () => {
      const user = await app
        .get(UserService)
        .register({ email: emailFor('concurrent-profile'), password });
      const results = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/v1/users/${user.id}/profile`)
          .set('Authorization', await testAuthorization(app, user.id))
          .send({ displayName: 'First', bio: 'Bio' }),
        request(app.getHttpServer())
          .patch(`/api/v1/users/${user.id}/profile`)
          .set('Authorization', await testAuthorization(app, user.id))
          .send({
            displayName: 'Second',
            avatarUrl: 'https://example.com/avatar.png',
          }),
      ]);
      expect(results.map((result) => result.status)).toEqual([200, 200]);
      expect(await profiles.countBy({ userId: user.id })).toBe(1);
      expect(await profiles.findOneByOrFail({ userId: user.id })).toMatchObject(
        { bio: 'Bio', avatarUrl: 'https://example.com/avatar.png' },
      );
    });

    it('rolls back a failed profile transaction without rolling back registration', async () => {
      const user = await app
        .get(UserService)
        .register({ email: emailFor('rollback-profile'), password });
      const repository = app.get(UserProfileRepo);
      const originalSave = repository.save.bind(repository);
      vi.spyOn(repository, 'save').mockImplementationOnce(
        async (data, manager) => {
          await originalSave(data, manager);
          await manager.query('SELECT 1 / 0');
          throw new Error('PostgreSQL should have rejected division by zero');
        },
      );
      const { UserProfileService } =
        await import('../src/modules/users/services/user-profile.service.js');
      await expect(
        app
          .get(UserProfileService)
          .updateByUserId(user.id, { displayName: 'An' }),
      ).rejects.toBeInstanceOf(QueryFailedError);
      expect(await profiles.countBy({ userId: user.id })).toBe(0);
      expect(await users.countBy({ id: user.id })).toBe(1);
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${user.id}/profile`)
        .set('Authorization', await testAuthorization(app, user.id))
        .send({ displayName: 'Retry' })
        .expect(200);
    });

    it('rejects an authenticated user updating another profile', async () => {
      const user = await app
        .get(UserService)
        .register({ email: emailFor('other-profile'), password });
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/users/${randomUUID()}/profile`)
        .set('Authorization', await testAuthorization(app, user.id))
        .send({ displayName: 'An' })
        .expect(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });
  },
);
