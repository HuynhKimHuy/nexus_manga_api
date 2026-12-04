import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import { vi } from 'vitest';
import { makeUser, makeUserProfile } from '../../../../test/fixtures/user.js';
import { UserRepo } from '../repositories/user.repo.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserProfileVo } from '../vo/user-profile.vo.js';
import { UserProfileService } from './user-profile.service.js';

const user = makeUser();
const profile = makeUserProfile();
const users = { findByIdForUpdate: vi.fn<UserRepo['findByIdForUpdate']>() };
const profiles = {
  findByUserId: vi.fn<UserProfileRepo['findByUserId']>(),
  save: vi.fn<UserProfileRepo['save']>(),
};
const database = new DataSource({ type: 'postgres' });
const manager = {} as EntityManager;
const runner = {
  manager,
  isReleased: false,
  startTransaction: vi.fn(),
  commitTransaction: vi.fn(),
  rollbackTransaction: vi.fn(),
  release: vi.fn(),
};
const service = new UserProfileService(
  profiles as unknown as UserProfileRepo,
  users as unknown as UserRepo,
  database,
);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(database, 'createQueryRunner').mockReturnValue(
    runner as unknown as QueryRunner,
  );
  users.findByIdForUpdate.mockResolvedValue(user);
  profiles.findByUserId.mockResolvedValue(null);
  profiles.save.mockResolvedValue(profile);
});

describe('UserProfileService', () => {
  it('creates the profile on the first update and returns a profile VO', async () => {
    await expect(
      service.updateByUserId(user.id, { displayName: ' Nguyễn An ' }),
    ).resolves.toEqual(new UserProfileVo(profile));
    expect(users.findByIdForUpdate).toHaveBeenCalledWith(user.id, manager);
    expect(profiles.findByUserId).toHaveBeenCalledWith(user.id, manager);
    expect(profiles.save).toHaveBeenCalledWith(
      { userId: user.id, displayName: 'Nguyễn An', avatarUrl: null, bio: null },
      manager,
    );
    expect(runner.commitTransaction).toHaveBeenCalledOnce();
  });

  it('requires displayName only when creating the profile', async () => {
    await expect(
      service.updateByUserId(user.id, { bio: 'Bio' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
      details: [{ field: 'displayName', message: expect.any(String) }],
    });
    expect(profiles.save).not.toHaveBeenCalled();
    expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
  });

  it('rejects updates for missing users before accessing a profile', async () => {
    users.findByIdForUpdate.mockResolvedValueOnce(null);
    await expect(
      service.updateByUserId(user.id, { displayName: 'An' }),
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND', status: 404 });
    expect(profiles.findByUserId).not.toHaveBeenCalled();
    expect(profiles.save).not.toHaveBeenCalled();
  });

  it('preserves omitted fields and clears explicitly nullable values', async () => {
    profiles.findByUserId.mockResolvedValueOnce(
      makeUserProfile({
        avatarUrl: 'https://example.com/avatar.png',
        bio: 'Bio',
      }),
    );
    await service.updateByUserId(user.id, { bio: null });
    expect(profiles.save).toHaveBeenCalledWith(
      {
        userId: user.id,
        displayName: profile.displayName,
        avatarUrl: 'https://example.com/avatar.png',
        bio: null,
      },
      manager,
    );
  });

  it('validates empty updates before starting a transaction', async () => {
    await expect(service.updateByUserId(user.id, {})).rejects.toThrow();
    expect(runner.startTransaction).not.toHaveBeenCalled();
  });

  it('rolls back profile write failures without changing the account', async () => {
    const error = new Error('Profile save failed');
    profiles.save.mockRejectedValueOnce(error);
    await expect(
      service.updateByUserId(user.id, { displayName: 'An' }),
    ).rejects.toBe(error);
    expect(runner.rollbackTransaction).toHaveBeenCalledOnce();
    expect(runner.commitTransaction).not.toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalledOnce();
  });

  it('returns ProfileVo and reports a profile not yet completed', async () => {
    profiles.findByUserId
      .mockResolvedValueOnce(profile)
      .mockResolvedValueOnce(null);
    await expect(service.findByUserId(user.id)).resolves.toEqual(
      new UserProfileVo(profile),
    );
    await expect(service.findByUserId(user.id)).rejects.toMatchObject({
      code: 'USER_PROFILE_NOT_FOUND',
      status: 404,
    });
  });
});
