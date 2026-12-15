import { GenreRepository } from '../../genres/repositories/genre.repo.js';
import { R2StorageService } from '../../storage/r2-storage-service.js';
import { HttpStatus } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { QueryFailedError, type EntityManager } from 'typeorm';
import { vi } from 'vitest';
import { makeManga } from '../../../../test/fixtures/manga.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import type { CreateMangaDto } from '../dto/create-manga.dto.js';
import { MangaRepo } from '../repositories/mangas.repo.js';
import { MangaService } from './mangas.service.js';

describe('MangaService', () => {
  let module: TestingModule;
  let service: MangaService;
  const genreRepository = { findByIds: vi.fn() };
  const repository = {
    transaction: vi.fn<MangaRepo['transaction']>(),
    findForUpdate: vi.fn<MangaRepo['findForUpdate']>(),
    saveWithGenres: vi.fn<MangaRepo['saveWithGenres']>(),
    findAll: vi.fn<MangaRepo['findAll']>(),
    findById: vi.fn<MangaRepo['findById']>(),
    create: vi.fn<MangaRepo['create']>(),
    updateById: vi.fn<MangaRepo['updateById']>(),
    deleteTree: vi.fn<MangaRepo['deleteTree']>(),
    isPageReferenced: vi.fn<MangaRepo['isPageReferenced']>(),
  };

  const storage = { uploadObject: vi.fn(), deleteObject: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    module = await Test.createTestingModule({
      providers: [
        MangaService,
        { provide: GenreRepository, useValue: genreRepository },
        { provide: MangaRepo, useValue: repository },
        { provide: R2StorageService, useValue: storage },
      ],
    }).compile();
    service = module.get(MangaService);
  });

  const manager = {} as EntityManager;
  it('deletes a manga tree then cleans only unreferenced R2 pages', async () => {
    repository.deleteTree.mockResolvedValueOnce(['removed', 'shared']);
    repository.isPageReferenced
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    await service.deleteById('manga-id');
    expect(storage.deleteObject).toHaveBeenCalledExactlyOnceWith('removed');
  });
  it('returns 404 for a missing manga during deletion', async () => {
    repository.deleteTree.mockResolvedValueOnce(null);
    await expect(service.deleteById('missing')).rejects.toMatchObject({
      code: ErrorCode.MANGA_NOT_FOUND,
    });
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });
  it('never removes R2 images when database deletion fails', async () => {
    repository.deleteTree.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(service.deleteById('manga-id')).rejects.toThrow(
      'DB unavailable',
    );
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });
  const genre = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Action',
    slug: 'action',
  };
  it('deduplicates UUIDs and validates genres in the write transaction', async () => {
    repository.transaction.mockImplementation((work) => work(manager));
    genreRepository.findByIds.mockResolvedValue([genre]);
    repository.create.mockResolvedValue(makeManga());
    const dto = {
      title: 'Manga',
      slug: 'manga',
      genreIds: [genre.id, genre.id.toUpperCase()],
    };
    await service.createManga(dto);
    expect(genreRepository.findByIds).toHaveBeenCalledExactlyOnceWith(
      [genre.id],
      manager,
    );
    expect(repository.create).toHaveBeenCalledExactlyOnceWith(dto, manager, [
      genre,
    ]);
  });
  it('rejects missing genres before creating manga', async () => {
    repository.transaction.mockImplementation((work) => work(manager));
    genreRepository.findByIds.mockResolvedValue([]);
    await expect(
      service.createManga({
        title: 'Manga',
        slug: 'manga',
        genreIds: [genre.id],
      }),
    ).rejects.toMatchObject({ code: 'GENRE_NOT_FOUND' });
    expect(repository.create).not.toHaveBeenCalled();
  });
  it.each([{ ids: [] as string[] }, { ids: [genre.id] }])(
    'replaces genres atomically with $ids',
    async ({ ids }) => {
      repository.transaction.mockImplementation((work) => work(manager));
      const manga = makeManga();
      repository.findForUpdate.mockResolvedValue(manga);
      const genres = ids.length ? [genre] : [];
      genreRepository.findByIds.mockResolvedValue(genres);
      repository.saveWithGenres.mockResolvedValue(manga);
      const dto = { title: 'Updated', genreIds: ids };
      await service.updateById(manga.id, dto);
      expect(repository.findForUpdate).toHaveBeenCalledWith(manga.id, manager);
      expect(repository.saveWithGenres).toHaveBeenCalledWith(
        manga,
        dto,
        genres,
        manager,
      );
      expect(repository.updateById).not.toHaveBeenCalled();
    },
  );
  it('preserves genres when genreIds is omitted', async () => {
    const manga = makeManga();
    repository.findById.mockResolvedValue(manga);
    repository.updateById.mockResolvedValue({
      affected: 1,
      raw: [],
      generatedMaps: [],
    });
    await service.updateById(manga.id, { isFeatured: true });
    expect(repository.updateById).toHaveBeenCalledWith(manga.id, {
      isFeatured: true,
    });
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(genreRepository.findByIds).not.toHaveBeenCalled();
  });

  afterEach(async () => {
    await module?.close();
  });

  const cover = {
    buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
    mimetype: 'image/png',
  } as Express.Multer.File;

  it('uses cover bytes rather than client MIME or filename', async () => {
    repository.findById.mockResolvedValue(makeManga());
    storage.uploadObject.mockResolvedValue(
      'https://images.example.com/cover.png',
    );
    await service.uploadCover('manga', {
      ...cover,
      mimetype: 'image/jpeg',
      originalname: 'fake.jpg',
    });
    expect(storage.uploadObject).toHaveBeenCalledWith(
      expect.stringMatching(/\.png$/),
      cover.buffer,
      'image/png',
    );
  });

  it.each(['image/png', 'application/octet-stream'])(
    'rejects invalid cover bytes labeled %s with HTTP 400',
    async (mimetype) => {
      repository.findById.mockResolvedValue(makeManga());
      await expect(
        service.uploadCover('manga', {
          ...cover,
          mimetype,
          buffer: Buffer.from('invalid'),
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(storage.uploadObject).not.toHaveBeenCalled();
    },
  );

  it('uploads the cover and persists its public URL', async () => {
    const dto = { title: 'Manga', slug: 'manga' };
    storage.uploadObject.mockResolvedValueOnce(
      'https://images.example.com/cover.png',
    );
    repository.create.mockResolvedValueOnce(makeManga());
    await service.createManga(dto, cover);
    expect(storage.uploadObject).toHaveBeenCalledWith(
      expect.stringMatching(/^mangas\/covers\/[0-9a-f-]+\.png$/),
      cover.buffer,
      'image/png',
    );
    expect(repository.create).toHaveBeenCalledWith({
      ...dto,
      coverImage: 'https://images.example.com/cover.png',
    });
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('retains the uploaded cover when the database commit outcome is unknown', async () => {
    storage.uploadObject.mockResolvedValueOnce(
      'https://images.example.com/cover.png',
    );
    storage.deleteObject.mockResolvedValueOnce(undefined);
    const error = new Error('Database failed');
    repository.create.mockRejectedValueOnce(error);
    await expect(
      service.createManga({ title: 'Manga', slug: 'manga' }, cover),
    ).rejects.toBe(error);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('does not insert a manga when upload fails', async () => {
    const error = new Error('Upload failed');
    storage.uploadObject.mockRejectedValueOnce(error);
    await expect(
      service.createManga({ title: 'Manga', slug: 'manga' }, cover),
    ).rejects.toBe(error);
    expect(repository.create).not.toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('S01 findAll delegates to the repository and returns its list', async () => {
    const mangas = [makeManga()];
    repository.findAll.mockResolvedValueOnce(mangas);

    await expect(service.findAll()).resolves.toBe(mangas);
    expect(repository.findAll).toHaveBeenCalledExactlyOnceWith();
  });

  it('S02 findById returns an existing manga', async () => {
    const manga = makeManga();
    repository.findById.mockResolvedValueOnce(manga);

    await expect(service.findById(manga.id)).resolves.toBe(manga);
    expect(repository.findById).toHaveBeenCalledExactlyOnceWith(manga.id);
  });

  it('S03 findById throws MANGA_NOT_FOUND for a missing manga', async () => {
    const id = makeManga().id;
    repository.findById.mockResolvedValueOnce(null);

    const result = service.findById(id);
    await expect(result).rejects.toBeInstanceOf(BusinessException);
    await expect(result).rejects.toMatchObject({
      code: ErrorCode.MANGA_NOT_FOUND,
      resourceId: id,
      status: HttpStatus.NOT_FOUND,
    });
    expect(repository.findById).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('S04 createManga forwards the full DTO and returns the saved manga', async () => {
    const dto: CreateMangaDto = {
      title: 'One Piece',
      slug: 'one-piece',
      coverImage: 'https://example.com/cover.jpg',
      author: 'Eiichiro Oda',
      artist: 'Eiichiro Oda',
      status: 'ongoing',
      releaseYear: 1997,
    };
    const saved = makeManga(dto);
    repository.create.mockResolvedValueOnce(saved);

    await expect(service.createManga(dto)).resolves.toBe(saved);
    expect(repository.create).toHaveBeenCalledExactlyOnceWith(dto);
    expect(repository.create.mock.calls[0]?.[0]).toBe(dto);
  });

  it.each([
    ['S05', '23505', 'duplicate key'],
    ['S06', '08006', 'connection failure'],
  ])(
    '%s createManga preserves database error %s (%s)',
    async (_id, code, message) => {
      const dto = { title: 'One Piece', slug: 'one-piece' };
      const error = new QueryFailedError(
        'INSERT INTO tbl_mangas ...',
        [],
        Object.assign(new Error(message), { code }),
      );
      repository.create.mockRejectedValueOnce(error);

      await expect(service.createManga(dto)).rejects.toBe(error);
      expect(repository.create).toHaveBeenCalledExactlyOnceWith(dto);
    },
  );

  it('S07 findById preserves database errors instead of reporting not found', async () => {
    const error = new Error('Database unavailable');
    const id = makeManga().id;
    repository.findById.mockRejectedValueOnce(error);

    await expect(service.findById(id)).rejects.toBe(error);
    expect(repository.findById).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('S08 updateById throws MANGA_NOT_FOUND without updating a missing manga', async () => {
    const id = makeManga().id;
    repository.findById.mockResolvedValueOnce(null);

    const result = service.updateById(id, { title: 'Updated manga' });

    await expect(result).rejects.toBeInstanceOf(BusinessException);
    await expect(result).rejects.toMatchObject({
      code: ErrorCode.MANGA_NOT_FOUND,
      resourceId: id,
      status: HttpStatus.NOT_FOUND,
    });
    expect(repository.updateById).not.toHaveBeenCalled();
  });

  it('S09 updateById throws MANGA_NOT_FOUND when the manga disappears before updating', async () => {
    const manga = makeManga();
    const data = { title: 'Updated manga' };
    repository.findById.mockResolvedValueOnce(manga);
    repository.updateById.mockResolvedValueOnce({
      affected: 0,
      generatedMaps: [],
      raw: [],
    });

    const result = service.updateById(manga.id, data);

    await expect(result).rejects.toBeInstanceOf(BusinessException);
    await expect(result).rejects.toMatchObject({
      code: ErrorCode.MANGA_NOT_FOUND,
      resourceId: manga.id,
      status: HttpStatus.NOT_FOUND,
    });
    expect(repository.updateById).toHaveBeenCalledExactlyOnceWith(
      manga.id,
      data,
    );
    expect(repository.findById).toHaveBeenCalledTimes(1);
  });

  it.each(['create', 'update'] as const)(
    'maps a slug conflict during %s to a business error and preserves its cause',
    async (operation) => {
      const manga = makeManga();
      const error = new QueryFailedError(
        'private SQL',
        [],
        Object.assign(new Error('duplicate slug'), {
          code: '23505',
          constraint: 'tbl_mangas_slug_key',
        }),
      );
      repository.findById.mockResolvedValueOnce(manga);
      const result =
        operation === 'create'
          ? (repository.create.mockRejectedValueOnce(error),
            service.createManga({ title: 'Manga', slug: 'duplicate' }))
          : (repository.updateById.mockRejectedValueOnce(error),
            service.updateById(manga.id, { slug: 'duplicate' }));
      await expect(result).rejects.toBeInstanceOf(BusinessException);
      await expect(result).rejects.toMatchObject({
        code: 'MANGA_SLUG_ALREADY_EXISTS',
        status: 409,
        message: 'Manga slug already exists',
        cause: error,
      });
    },
  );

  it.each([
    ['23505', 'tbl_mangas_pkey'],
    ['08006', undefined],
  ])(
    'does not mislabel update database errors %s (%s) as slug conflicts',
    async (code, constraint) => {
      const manga = makeManga();
      const error = new QueryFailedError(
        'UPDATE ...',
        [],
        Object.assign(new Error('Database error'), { code, constraint }),
      );
      repository.findById.mockResolvedValueOnce(manga);
      repository.updateById.mockRejectedValueOnce(error);
      await expect(
        service.updateById(manga.id, { title: 'Updated' }),
      ).rejects.toBe(error);
    },
  );
});
