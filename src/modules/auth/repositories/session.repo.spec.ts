import { IsNull, type EntityManager, type Repository } from 'typeorm';
import { vi } from 'vitest';
import { UserSession } from '../entities/user-session.entity.js';
import { SessionRepo } from './session.repo.js';

function mockRepository() {
  return {
    create: vi.fn((data) => Object.assign(new UserSession(), data)),
    save: vi.fn(async (session) => session),
    findOneBy: vi.fn(async () => null),
    findOne: vi.fn(async () => null),
    update: vi.fn(async () => ({ affected: 1, raw: [], generatedMaps: [] })),
  };
}

describe('SessionRepo', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const userId = '550e8400-e29b-41d4-a716-446655440001';
  let fallback: ReturnType<typeof mockRepository>;
  let transactional: ReturnType<typeof mockRepository>;
  let manager: EntityManager;
  let repo: SessionRepo;

  beforeEach(() => {
    fallback = mockRepository();
    transactional = mockRepository();
    manager = {
      getRepository: vi.fn(() => transactional),
    } as unknown as EntityManager;
    repo = new SessionRepo(fallback as unknown as Repository<UserSession>);
  });

  it('creates a session using the injected repository', async () => {
    const data = { userId, expiresAt: new Date('2030-01-01T00:00:00Z') };
    await expect(repo.create(data)).resolves.toMatchObject(data);
    expect(fallback.save).toHaveBeenCalledOnce();
  });

  it('finds a session using the injected repository', async () => {
    await expect(repo.findById(id)).resolves.toBeNull();
    expect(fallback.findOneBy).toHaveBeenCalledWith({ id });
  });

  it('locks sessions through the supplied transaction manager', async () => {
    await expect(repo.findByIdForUpdate(id, manager)).resolves.toBeNull();
    expect(transactional.findOne).toHaveBeenCalledWith({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    expect(fallback.findOne).not.toHaveBeenCalled();
    expect(fallback.findOneBy).not.toHaveBeenCalled();
  });

  it.each(['revokeById', 'revokeByUserId', 'updateLastUsedAt'] as const)(
    '%s excludes revoked sessions',
    async (method) => {
      const byUser = method === 'revokeByUserId';
      const targetId = byUser ? userId : id;
      await expect(repo[method](targetId)).resolves.toMatchObject({
        affected: 1,
      });
      expect(fallback.update).toHaveBeenCalledWith(
        { ...(byUser ? { userId } : { id }), revokedAt: IsNull() },
        {
          [method === 'updateLastUsedAt' ? 'lastUsedAt' : 'revokedAt']:
            expect.any(Function),
        },
      );
    },
  );
});
