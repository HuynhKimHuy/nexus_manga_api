import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource, Like, QueryFailedError, type Repository } from 'typeorm';
import { vi } from 'vitest';
import { User } from '../src/modules/users/entities/user.entity.js';
import { UserProfile } from '../src/modules/users/entities/user-profile.entity.js';
import { UserService } from '../src/modules/users/services/user.service.js';
import { UserProfileService } from '../src/modules/users/services/user-profile.service.js';
import { UserProfileRepo } from '../src/modules/users/repositories/user-profile.repo.js';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';

describe.skipIf(!postgresTestsEnabled)('User services (PostgreSQL 18)', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  let users: Repository<User>;
  let profiles: Repository<UserProfile>;
  let service: UserService;
  const emailPrefix = `qa-${randomUUID()}-`;
  const emailFor = (name: string) => `${emailPrefix}${name}@example.com`;

  beforeAll(async () => {
    app = await createPostgresTestApp();
    database = app.get(DataSource);
    users = database.getRepository(User);
    profiles = database.getRepository(UserProfile);
    service = app.get(UserService);
  }, 30000);

  afterEach(async () => {
    vi.restoreAllMocks();
    if (!database?.isInitialized) return;
    // Delete only records owned by this suite, in foreign-key order.
    await database.query(
      'DELETE FROM tbl_user_profiles WHERE user_id IN (SELECT id FROM tbl_users WHERE email LIKE $1)',
      [`${emailPrefix}%`],
    );
    await users.delete({ email: Like(`${emailPrefix}%`) });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('commits a user and profile with defaults and returns only approved fields', async () => {
    const email = emailFor('defaults');
    const result = await service.createUser({
      email,
      passwordHash: 'already-hashed-password',
      googleSub: `${emailPrefix}GoogleSubjectABC`,
    });
    expect(await users.countBy({ email })).toBe(1);
    expect(await profiles.countBy({ userId: result.id })).toBe(1);
    expect(result).toMatchObject({
      email,
      role: 'USER',
      status: 'ACTIVE',
      emailVerifiedAt: null,
    });
    expect(result.profile).toMatchObject({
      userId: result.id,
      displayName: email.split('@')[0].slice(0, 100),
      avatarUrl: null,
      bio: null,
    });
    expect(result.createdAt).toBeInstanceOf(Date);
    const expectedKeys = [
      'id',
      'email',
      'role',
      'status',
      'emailVerifiedAt',
      'createdAt',
      'updatedAt',
    ];
    expect(Object.keys(result).sort()).toEqual(
      [...expectedKeys, 'profile'].sort(),
    );
    const withProfile = await service.findByIdWithProfile(result.id);
    expect(withProfile).toEqual(result);
    expect(Object.keys(withProfile.profile!).sort()).toEqual(
      [
        'userId',
        'displayName',
        'avatarUrl',
        'bio',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
    for (const lookup of [
      service.findById(result.id),
      service.findByEmail(email),
      service.findByGoogleSub(`${emailPrefix}GoogleSubjectABC`),
    ]) {
      expect(Object.keys((await lookup)!).sort()).toEqual(expectedKeys.sort());
    }
    expect(await service.findByEmailWithPassword(email)).toMatchObject({
      passwordHash: 'already-hashed-password',
    });
  });

  it('rolls back the inserted user when the profile write fails in PostgreSQL', async () => {
    const email = emailFor('rollback');
    let attemptedUserId: string | undefined;
    vi.spyOn(app.get(UserProfileRepo), 'create').mockImplementationOnce(
      async (data, manager) => {
        if (!manager)
          throw new Error('Profile creation must use the transaction manager');
        attemptedUserId = data.userId;
        // Prove that the user insert happened and is visible inside this transaction.
        expect(
          await manager.getRepository(User).countBy({ id: data.userId }),
        ).toBe(1);
        // Force a real PostgreSQL NOT NULL failure during the profile insert.
        await manager.query(
          'INSERT INTO tbl_user_profiles (user_id, display_name) VALUES ($1, NULL)',
          [data.userId],
        );
        throw new Error('The invalid profile insert should have failed');
      },
    );
    const creation = service.createUser({ email });
    await expect(creation).rejects.toBeInstanceOf(QueryFailedError);
    await expect(creation).rejects.toMatchObject({
      driverError: { code: '23502' },
    });
    expect(attemptedUserId).toBeDefined();
    expect(await users.countBy({ email })).toBe(0);
    expect(await profiles.countBy({ userId: attemptedUserId! })).toBe(0);
    // The rolled-back connection remains usable for subsequent creation.
    const retry = await service.createUser({ email });
    expect(await profiles.countBy({ userId: retry.id })).toBe(1);
  });

  it('commits exactly one user/profile pair for concurrent requests with the same email', async () => {
    const email = emailFor('concurrent');
    const results = await Promise.allSettled([
      service.createUser({ email }, { displayName: 'First' }),
      service.createUser({ email }, { displayName: 'Second' }),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({
      code: 'USER_EMAIL_ALREADY_EXISTS',
      status: 409,
    });
    const user = await users.findOneByOrFail({ email });
    expect(await users.countBy({ email })).toBe(1);
    expect(await profiles.countBy({ userId: user.id })).toBe(1);
    // These are the only rows owned by this test, so no extra profile survived.
    const ownedProfiles: { count: string }[] = await database.query(
      'SELECT COUNT(*) AS count FROM tbl_user_profiles p JOIN tbl_users u ON u.id = p.user_id WHERE u.email LIKE $1',
      [`${emailPrefix}%`],
    );
    expect(Number(ownedProfiles[0].count)).toBe(1);
  });

  it('prevents overwriting an existing profile and can backfill a legacy user', async () => {
    const result = await service.createUser({ email: emailFor('existing') });
    const profileService = app.get(UserProfileService);
    await expect(
      profileService.createUserProfile({
        userId: result.id,
        displayName: 'Overwrite',
      }),
    ).rejects.toMatchObject({
      code: 'USER_PROFILE_ALREADY_EXISTS',
      status: 409,
    });
    expect(await profiles.findOneByOrFail({ userId: result.id })).toMatchObject(
      result.profile!,
    );
    const legacyUser = await users.save(
      users.create({ email: emailFor('legacy') }),
    );
    const backfilled = await profileService.createUserProfile({
      userId: legacyUser.id,
      displayName: '  Nguyễn An  ',
    });
    expect(backfilled.displayName).toBe('Nguyễn An');
    expect(await profiles.countBy({ userId: legacyUser.id })).toBe(1);
  });
});
