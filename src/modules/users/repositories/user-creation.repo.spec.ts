import { type EntityManager, type Repository } from 'typeorm';
import { vi } from 'vitest';
import { User } from '../entities/user.entity.js';
import { UserProfile } from '../entities/user-profile.entity.js';
import { UserRepo } from './user.repo.js';
import { UserProfileRepo } from './user-profile.repo.js';

const userId = '550e8400-e29b-41d4-a716-446655440000';
function mockRepository<T>() {
  return {
    create: vi.fn((data: T) => data),
    save: vi.fn(async (data: T) => data),
    findOne: vi.fn(async () => null),
    findOneByOrFail: vi.fn(async () => ({})),
  };
}

describe('User repositories', () => {
  it('saves accounts through the transaction repository', async () => {
    const fallback = mockRepository<User>();
    const transactional = mockRepository<User>();
    const manager = { getRepository: vi.fn(() => transactional) };
    const repo = new UserRepo(fallback as unknown as Repository<User>);
    const data = { email: 'user@example.com', passwordHash: 'encoded-hash' };
    await repo.create(data, manager as unknown as EntityManager);
    expect(manager.getRepository).toHaveBeenCalledWith(User);
    expect(transactional.save).toHaveBeenCalledWith(data);
    expect(fallback.save).not.toHaveBeenCalled();
  });

  it('locks the parent account while completing/updating a profile', async () => {
    const transactional = mockRepository<User>();
    const manager = { getRepository: vi.fn(() => transactional) };
    const repo = new UserRepo({} as Repository<User>);
    await repo.findByIdForUpdate(userId, manager as unknown as EntityManager);
    expect(transactional.findOne).toHaveBeenCalledWith({
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('saves profile fields through the same transaction repository', async () => {
    const fallback = mockRepository<UserProfile>();
    const transactional = mockRepository<UserProfile>();
    const manager = { getRepository: vi.fn(() => transactional) };
    const repo = new UserProfileRepo(
      fallback as unknown as Repository<UserProfile>,
    );
    const data = { userId, displayName: 'An', avatarUrl: null, bio: null };
    await repo.save(data, manager as unknown as EntityManager);
    expect(manager.getRepository).toHaveBeenCalledWith(UserProfile);
    expect(transactional.save).toHaveBeenCalledWith(data);
    expect(transactional.findOneByOrFail).toHaveBeenCalledWith({ userId });
    expect(fallback.save).not.toHaveBeenCalled();
  });
});
