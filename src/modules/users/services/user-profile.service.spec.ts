import { QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { User } from '../entities/user.entity.js';
import { UserProfile } from '../entities/user-profile.entity.js';
import { UserRepo } from '../repositories/user.repo.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserProfileService } from './user-profile.service.js';

const userId = '550e8400-e29b-41d4-a716-446655440000';
const profile = Object.assign(new UserProfile(), {
  userId,
  displayName: 'An',
  bio: 'Bio',
});
const repository = {
  findByUserId: vi.fn<UserProfileRepo['findByUserId']>(),
  create: vi.fn<UserProfileRepo['create']>(),
  updateByUserId: vi.fn<UserProfileRepo['updateByUserId']>(),
};
const users = { findById: vi.fn<UserRepo['findById']>() };
const service = new UserProfileService(
  repository as unknown as UserProfileRepo,
  users as unknown as UserRepo,
);

beforeEach(() => {
  vi.resetAllMocks();
  users.findById.mockResolvedValue(Object.assign(new User(), { id: userId }));
  repository.findByUserId.mockResolvedValue(null);
});

describe('UserProfileService', () => {
  it('validates and trims a new profile', async () => {
    repository.create.mockResolvedValueOnce(profile);
    await expect(
      service.createUserProfile({ userId, displayName: ' An ' }),
    ).resolves.toBe(profile);
    expect(repository.create).toHaveBeenCalledWith({
      userId,
      displayName: 'An',
    });
  });

  it('rejects a profile for a missing user', async () => {
    users.findById.mockResolvedValueOnce(null);
    await expect(
      service.createUserProfile({ userId, displayName: 'An' }),
    ).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      resourceId: userId,
      status: 404,
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('prevents overwriting an existing profile', async () => {
    repository.findByUserId.mockResolvedValueOnce(profile);
    await expect(
      service.createUserProfile({ userId, displayName: 'New name' }),
    ).rejects.toMatchObject({
      code: 'USER_PROFILE_ALREADY_EXISTS',
      status: 409,
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('reports a missing profile on lookup and update', async () => {
    await expect(service.findByUserId(userId)).rejects.toMatchObject({
      code: 'USER_PROFILE_NOT_FOUND',
      status: 404,
      resourceId: userId,
    });
    await expect(
      service.updateByUserId(userId, { bio: null }),
    ).rejects.toMatchObject({ code: 'USER_PROFILE_NOT_FOUND' });
    expect(repository.updateByUserId).not.toHaveBeenCalled();
  });

  it('clears nullable fields and returns the saved profile', async () => {
    const updated = Object.assign(new UserProfile(), profile, {
      bio: null,
      avatarUrl: null,
    });
    repository.findByUserId
      .mockResolvedValueOnce(profile)
      .mockResolvedValueOnce(updated);
    repository.updateByUserId.mockResolvedValueOnce({
      affected: 1,
      raw: [],
      generatedMaps: [],
    });
    await expect(
      service.updateByUserId(userId, { bio: null, avatarUrl: null }),
    ).resolves.toBe(updated);
    expect(repository.updateByUserId).toHaveBeenCalledWith(userId, {
      bio: null,
      avatarUrl: null,
    });
  });

  it('reports a profile deleted during an update', async () => {
    repository.findByUserId.mockResolvedValueOnce(profile);
    repository.updateByUserId.mockResolvedValueOnce({
      affected: 0,
      raw: [],
      generatedMaps: [],
    });
    await expect(
      service.updateByUserId(userId, { bio: null }),
    ).rejects.toMatchObject({ code: 'USER_PROFILE_NOT_FOUND' });
  });

  it('rejects empty updates and invalid profiles before writing', async () => {
    await expect(service.updateByUserId(userId, {})).rejects.toThrow();
    await expect(
      service.createUserProfile({ userId, displayName: ' ' }),
    ).rejects.toThrow();
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.updateByUserId).not.toHaveBeenCalled();
  });

  it.each([
    ['23505', 'tbl_user_profiles_pkey', 'USER_PROFILE_ALREADY_EXISTS', 409],
    ['23503', 'fk_user_profiles_user', 'USER_NOT_FOUND', 404],
    ['23505', 'unrelated_constraint', undefined, undefined],
    ['08006', undefined, undefined, undefined],
  ])(
    'handles database error %s on %s',
    async (code, constraint, expectedCode, status) => {
      const error = new QueryFailedError(
        'SQL',
        [],
        Object.assign(new Error('DB error'), { code, constraint }),
      );
      repository.create.mockRejectedValueOnce(error);
      const result = service.createUserProfile({ userId, displayName: 'An' });
      if (expectedCode) {
        await expect(result).rejects.toMatchObject({
          code: expectedCode,
          status,
          resourceId: userId,
          cause: error,
        });
      } else {
        await expect(result).rejects.toBe(error);
      }
    },
  );
});
