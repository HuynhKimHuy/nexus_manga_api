import { vi } from 'vitest';
import { QueryFailedError } from 'typeorm';
import { GenreService } from './genre.service.js';
import { GenreRepository } from '../repositories/genre.repo.js';
import { Genre } from '../entities/genre.entity.js';
import {
  createGenreSchema,
  updateGenreSchema,
} from '../dto/create-genre.dto.js';

describe('GenreService', () => {
  const repository = {
    create: vi.fn(),
    updateById: vi.fn(),
    findById: vi.fn(),
    deleteById: vi.fn(),
    findAll: vi.fn(),
  };
  const service = new GenreService(repository as unknown as GenreRepository);
  const dto = { name: 'Action', slug: 'action' };
  beforeEach(() => vi.resetAllMocks());
  it('creates a genre', async () => {
    const saved = Object.assign(new Genre(), dto);
    repository.create.mockResolvedValue(saved);
    await expect(service.create(dto)).resolves.toBe(saved);
  });
  it.each(['create', 'update'] as const)(
    'maps only the slug unique constraint on %s',
    async (method) => {
      const error = new QueryFailedError(
        'SQL',
        [],
        Object.assign(new Error(), {
          code: '23505',
          constraint: 'tbl_genres_slug_key',
        }),
      );
      repository.create.mockRejectedValue(error);
      repository.updateById.mockRejectedValue(error);
      await expect(
        method === 'create' ? service.create(dto) : service.update('id', dto),
      ).rejects.toMatchObject({
        code: 'GENRE_SLUG_ALREADY_EXISTS',
        status: 409,
      });
    },
  );
  it('preserves unrelated database errors', async () => {
    const error = new Error('connection failed');
    repository.create.mockRejectedValue(error);
    await expect(service.create(dto)).rejects.toBe(error);
  });
  it.each(['update', 'delete'] as const)(
    'reports missing genres on %s',
    async (method) => {
      repository.updateById.mockResolvedValue({ affected: 0 });
      repository.deleteById.mockResolvedValue({ affected: 0 });
      await expect(
        method === 'update' ? service.update('id', dto) : service.delete('id'),
      ).rejects.toMatchObject({ code: 'GENRE_NOT_FOUND', status: 404 });
    },
  );
  it('validates limits, unknown fields and empty updates', () => {
    expect(
      createGenreSchema.parse({
        name: ' Action ',
        slug: 'action',
        description: null,
      }),
    ).toEqual({ ...dto, description: null });
    expect(
      createGenreSchema.safeParse({ ...dto, name: 'x'.repeat(101) }).success,
    ).toBe(false);
    expect(
      createGenreSchema.safeParse({ ...dto, privileged: true }).success,
    ).toBe(false);
    expect(updateGenreSchema.safeParse({}).success).toBe(false);
  });
});
