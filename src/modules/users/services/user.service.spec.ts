import {
  DataSource,
  QueryFailedError,
  type EntityManager,
  type QueryRunner,
} from 'typeorm';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserProfile } from '../entities/user-profile.entity.js';
import { vi } from 'vitest';
import { User } from '../entities/user.entity.js';
import { UserRole, UserStatus } from '../enums/user.enum.js';
import { UserRepo } from '../repositories/user.repo.js';
import { UserService } from './user.service.js';

const id = '550e8400-e29b-41d4-a716-446655440000';
const user = Object.assign(new User(), {
  id,
  email: 'user@example.com',
  passwordHash: 'AlreadyHashedABC',
  googleSub: 'GoogleSubjectABC',
  role: UserRole.USER,
  status: UserStatus.ACTIVE,
});

const repository = {
  findById: vi.fn<UserRepo['findById']>(),
  findByIdWithProfile: vi.fn<UserRepo['findByIdWithProfile']>(),
  findByEmail: vi.fn<UserRepo['findByEmail']>(),
  findByGoogleSub: vi.fn<UserRepo['findByGoogleSub']>(),
  findByEmailWithPassword: vi.fn<UserRepo['findByEmailWithPassword']>(),
  create: vi.fn<UserRepo['create']>(),
  updateById: vi.fn<UserRepo['updateById']>(),
};
const profileRepository = { create: vi.fn<UserProfileRepo['create']>() };
const dataSource = new DataSource({ type: 'postgres' });
const manager = {} as EntityManager;
const runner = {
  manager,
  isReleased: false,
  startTransaction: vi.fn(),
  commitTransaction: vi.fn(),
  rollbackTransaction: vi.fn(),
  release: vi.fn(),
};
const service = new UserService(
  repository as unknown as UserRepo,
  profileRepository as unknown as UserProfileRepo,
  dataSource,
);
const profile = Object.assign(new UserProfile(), {
  userId: id,
  displayName: 'user',
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(dataSource, 'createQueryRunner').mockReturnValue(
    runner as unknown as QueryRunner,
  );
  profileRepository.create.mockResolvedValue(profile);
});

describe('UserService', () => {
  it('omits the password hash when creating a user without mutating the entity', async () => {
    repository.create.mockResolvedValueOnce(user);
    const dto = { email: user.email, passwordHash: user.passwordHash };
    const result = await service.createUser(dto);
    expect(result).toMatchObject({ id, email: user.email });
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('googleSub');
    expect(user.passwordHash).toBe('AlreadyHashedABC');
    expect(repository.create).toHaveBeenCalledWith(dto, manager);
    expect(profileRepository.create).toHaveBeenCalledWith(
      { userId: id, displayName: 'user' },
      manager,
    );
    expect(result.profile).toMatchObject({ userId: id, displayName: 'user' });
    expect(runner.startTransaction).toHaveBeenCalledOnce();
    expect(runner.commitTransaction).toHaveBeenCalledOnce();
    expect(runner.rollbackTransaction).not.toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it.each(['findById', 'findByEmail', 'findByGoogleSub'] as const)(
    'returns only approved fields from %s',
    async (method) => {
      const entity = Object.assign(new User(), user, {
        futureSecret: 'must not leak',
      });
      repository[method].mockResolvedValueOnce(entity);
      const result = await service[method](
        method === 'findById' ? id : user.email,
      );
      expect(result).toEqual({
        id,
        email: user.email,
        role: user.role,
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      });
      expect(entity.passwordHash).toBe(user.passwordHash);
      expect(entity.googleSub).toBe(user.googleSub);
    },
  );

  it('does not include an unloaded profile and preserves an explicitly missing profile', async () => {
    repository.findById.mockResolvedValueOnce(user);
    expect(await service.findById(id)).not.toHaveProperty('profile');
    repository.findByIdWithProfile.mockResolvedValueOnce(
      Object.assign(new User(), user, { profile: null }),
    );
    expect(await service.findByIdWithProfile(id)).toHaveProperty(
      'profile',
      null,
    );
  });

  it('excludes nested user relations from loaded profiles', async () => {
    repository.findByIdWithProfile.mockResolvedValueOnce(
      Object.assign(new User(), user, {
        profile: Object.assign(new UserProfile(), profile, {
          user,
          futureSecret: 'must not leak',
        }),
      }),
    );
    const result = await service.findByIdWithProfile(id);
    expect(result.profile).toEqual({
      userId: id,
      displayName: 'user',
      avatarUrl: undefined,
      bio: undefined,
      createdAt: undefined,
      updatedAt: undefined,
    });
    expect(JSON.stringify(result)).not.toContain('AlreadyHashedABC');
    expect(JSON.stringify(result)).not.toContain('GoogleSubjectABC');
    expect(JSON.stringify(result)).not.toContain('must not leak');
  });

  it('creates a custom profile in the same transaction', async () => {
    repository.create.mockResolvedValueOnce(user);
    await service.createUser(
      { email: user.email },
      { displayName: '  Nguyễn An  ', bio: null },
    );
    expect(profileRepository.create).toHaveBeenCalledWith(
      { userId: id, displayName: 'Nguyễn An', bio: null },
      manager,
    );
    expect(runner.commitTransaction).toHaveBeenCalledOnce();
  });

  it('rolls back and releases the transaction when creating the profile fails', async () => {
    const error = new Error('Profile save failed');
    repository.create.mockResolvedValueOnce(user);
    profileRepository.create.mockRejectedValueOnce(error);
    await expect(service.createUser({ email: user.email })).rejects.toBe(error);
    expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
    expect(runner.commitTransaction).not.toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('propagates commit failures after rolling back', async () => {
    const error = new Error('Commit failed');
    repository.create.mockResolvedValueOnce(user);
    runner.commitTransaction.mockRejectedValueOnce(error);
    await expect(service.createUser({ email: user.email })).rejects.toBe(error);
    expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('rejects an invalid profile before starting a transaction', async () => {
    await expect(
      service.createUser({ email: user.email }, { displayName: ' ' }),
    ).rejects.toThrow();
    expect(runner.startTransaction).not.toHaveBeenCalled();
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('normalizes email lookups and exposes hashes only in the authentication lookup', async () => {
    repository.findByEmail.mockResolvedValueOnce(user);
    repository.findByEmailWithPassword.mockResolvedValueOnce(user);
    expect(await service.findByEmail(' User@Example.com ')).not.toHaveProperty(
      'passwordHash',
    );
    expect(await service.findByEmailWithPassword(' User@Example.com ')).toBe(
      user,
    );
    expect(repository.findByEmail).toHaveBeenCalledWith(user.email);
    expect(repository.findByEmailWithPassword).toHaveBeenCalledWith(user.email);
  });

  it('preserves Google subject casing and returns null for unknown identities', async () => {
    repository.findByGoogleSub.mockResolvedValueOnce(null);
    repository.findByEmail.mockResolvedValueOnce(null);
    await expect(
      service.findByGoogleSub('GoogleSubjectABC'),
    ).resolves.toBeNull();
    await expect(service.findByEmail(user.email)).resolves.toBeNull();
    expect(repository.findByGoogleSub).toHaveBeenCalledWith('GoogleSubjectABC');
  });

  it('returns a profile and excludes the password hash', async () => {
    repository.findByIdWithProfile.mockResolvedValueOnce(
      Object.assign(new User(), user, {
        profile: { userId: id, displayName: 'An' },
      }),
    );
    const result = await service.findByIdWithProfile(id);
    expect(result.profile).toMatchObject({ userId: id, displayName: 'An' });
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('googleSub');
  });

  it.each(['findById', 'findByIdWithProfile'] as const)(
    'reports missing users for %s',
    async (method) => {
      repository[method].mockResolvedValueOnce(null);
      await expect(service[method](id)).rejects.toMatchObject({
        code: 'USER_NOT_FOUND',
        status: 404,
        resourceId: id,
      });
    },
  );

  it('returns the persisted update without a password hash', async () => {
    repository.findById
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(
        Object.assign(new User(), user, { status: UserStatus.BANNED }),
      );
    repository.updateById.mockResolvedValueOnce({
      affected: 1,
      raw: [],
      generatedMaps: [],
    });
    const result = await service.updateById(id, { status: UserStatus.BANNED });
    expect(result.status).toBe(UserStatus.BANNED);
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('googleSub');
  });

  it('reports a user deleted during an update', async () => {
    repository.findById.mockResolvedValueOnce(user);
    repository.updateById.mockResolvedValueOnce({
      affected: 0,
      raw: [],
      generatedMaps: [],
    });
    await expect(
      service.updateById(id, { googleSub: null }),
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('rejects invalid input before writing', async () => {
    await expect(service.createUser({ email: 'invalid' })).rejects.toThrow();
    await expect(service.updateById(id, {})).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.updateById).not.toHaveBeenCalled();
  });

  describe.each(['create', 'update'] as const)('%s conflicts', (operation) => {
    it.each([
      ['tbl_users_email_key', 'USER_EMAIL_ALREADY_EXISTS'],
      ['tbl_users_google_sub_key', 'USER_GOOGLE_SUB_ALREADY_EXISTS'],
      ['unrelated_unique_constraint', undefined],
    ])('handles unique constraint %s', async (constraint, expectedCode) => {
      const error = new QueryFailedError(
        'SQL',
        [],
        Object.assign(new Error('duplicate'), { code: '23505', constraint }),
      );
      repository.create.mockRejectedValueOnce(error);
      repository.findById.mockResolvedValueOnce(user);
      repository.updateById.mockRejectedValueOnce(error);
      const result =
        operation === 'create'
          ? service.createUser({ email: user.email })
          : service.updateById(id, { googleSub: 'GoogleSubjectABC' });
      if (operation === 'create') {
        expect(profileRepository.create).not.toHaveBeenCalled();
      }
      if (expectedCode) {
        await expect(result).rejects.toMatchObject({
          code: expectedCode,
          status: 409,
          cause: error,
        });
      } else {
        await expect(result).rejects.toBe(error);
      }
      if (operation === 'create') {
        expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
        expect(runner.commitTransaction).not.toHaveBeenCalled();
        expect(runner.release).toHaveBeenCalledOnce();
      }
    });
  });
});
