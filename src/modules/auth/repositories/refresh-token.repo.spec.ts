import { IsNull, type EntityManager, type Repository } from 'typeorm';
import { vi } from 'vitest';
import { RefreshToken } from '../entities/refresh-token.entity.js';
import { RefreshTokenRepo } from './refresh-token.repo.js';

function mockRepository() {
  return {
    create: vi.fn((data) => Object.assign(new RefreshToken(), data)),
    save: vi.fn(async (token) => token),
    findOneBy: vi.fn<Repository<RefreshToken>['findOneBy']>(async () => null),
    update: vi.fn(
      async (_criteria: unknown, _update: { usedAt: () => string }) => ({
        affected: 1,
        raw: [],
        generatedMaps: [],
      }),
    ),
  };
}

describe('RefreshTokenRepo', () => {
  const id = '550e8400-e29b-41d4-a716-446655440000';
  const data = {
    sessionId: '550e8400-e29b-41d4-a716-446655440001',
    tokenHash: 'a'.repeat(64),
    expiresAt: new Date('2030-01-01T00:00:00Z'),
  };

  describe.each([false, true])('with transaction manager: %s', (useManager) => {
    let repository: ReturnType<typeof mockRepository>;
    let fallback: ReturnType<typeof mockRepository>;
    let manager: EntityManager | undefined;
    let repo: RefreshTokenRepo;

    beforeEach(() => {
      fallback = mockRepository();
      repository = useManager ? mockRepository() : fallback;
      manager = useManager
        ? ({
            getRepository: vi.fn(() => repository),
          } as unknown as EntityManager)
        : undefined;
      repo = new RefreshTokenRepo(
        fallback as unknown as Repository<RefreshToken>,
      );
    });

    afterEach(() => {
      if (manager) {
        expect(fallback.create).not.toHaveBeenCalled();
        expect(fallback.save).not.toHaveBeenCalled();
        expect(fallback.findOneBy).not.toHaveBeenCalled();
        expect(fallback.update).not.toHaveBeenCalled();
      }
    });

    it('persists the new token hash and expiry', async () => {
      await expect(repo.create(data, manager)).resolves.toMatchObject(data);
      expect(repository.create).toHaveBeenCalledWith(data);
      expect(repository.save).toHaveBeenCalledWith(expect.any(RefreshToken));
    });

    it('returns the matching token, including its usage state', async () => {
      const token = Object.assign(new RefreshToken(), data, {
        id,
        usedAt: new Date(),
      });
      repository.findOneBy.mockResolvedValue(token);
      await expect(repo.findByHash(data.tokenHash, manager)).resolves.toBe(
        token,
      );
      expect(repository.findOneBy).toHaveBeenCalledWith({
        tokenHash: data.tokenHash,
      });
    });

    it('returns null for an unknown hash', async () => {
      await expect(
        repo.findByHash(data.tokenHash, manager),
      ).resolves.toBeNull();
    });

    it('marks only unused tokens using the database timestamp', async () => {
      await expect(repo.markAsUsed(id, manager)).resolves.toMatchObject({
        affected: 1,
      });
      const [criteria, update] = repository.update.mock.calls[0];
      expect(criteria).toEqual({ id, usedAt: IsNull() });
      expect(update.usedAt()).toBe('CURRENT_TIMESTAMP');
    });

    it('exposes an unsuccessful claim to the caller', async () => {
      repository.update.mockResolvedValue({
        affected: 0,
        raw: [],
        generatedMaps: [],
      });
      await expect(repo.markAsUsed(id, manager)).resolves.toMatchObject({
        affected: 0,
      });
    });
  });
});
