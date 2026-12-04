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
  };
}

describe('User creation repositories', () => {
  it('saves the user through the supplied transaction manager', async () => {
    const fallback = mockRepository<User>();
    const transactional = mockRepository<User>();
    const manager = { getRepository: vi.fn(() => transactional) };
    const repository = new UserRepo(fallback as unknown as Repository<User>);
    await repository.create(
      { email: 'user@example.com' },
      manager as unknown as EntityManager,
    );
    expect(manager.getRepository).toHaveBeenCalledWith(User);
    expect(transactional.save).toHaveBeenCalledWith({
      email: 'user@example.com',
    });
    expect(fallback.save).not.toHaveBeenCalled();
  });

  it('saves the profile through the supplied transaction manager', async () => {
    const fallback = mockRepository<UserProfile>();
    const transactional = mockRepository<UserProfile>();
    const manager = { getRepository: vi.fn(() => transactional) };
    const repository = new UserProfileRepo(
      fallback as unknown as Repository<UserProfile>,
    );
    await repository.create(
      { userId, displayName: ' An ' },
      manager as unknown as EntityManager,
    );
    expect(manager.getRepository).toHaveBeenCalledWith(UserProfile);
    expect(transactional.save).toHaveBeenCalledWith({
      userId,
      displayName: 'An',
    });
    expect(fallback.save).not.toHaveBeenCalled();
  });
});
