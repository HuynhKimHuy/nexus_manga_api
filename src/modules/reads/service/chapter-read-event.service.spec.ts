import { Test, type TestingModule } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { ChapterReadEventEntity } from '../entities/chaper-read-event.entity.js';
import { Chapters } from '../../chapters/entities/chapters.entity.js';
import { ChapterReadEventRepo } from '../repositories/chapter-read-envent.js';
import { ChapterReadEventService } from './chapter-read-event.service.js';

describe('ChapterReadEventService', () => {
  let module: TestingModule;
  let service: ChapterReadEventService;
  const manager = {} as EntityManager;
  const chapter = Object.assign(new Chapters(), {
    id: '550e8400-e29b-41d4-a716-446655440000',
    mangaId: '550e8400-e29b-41d4-a716-446655440001',
  });
  const readerKey = 'reader-1';
  const now = new Date('2026-12-28T12:00:00.000Z');
  const repo = {
    lockReadPair: vi.fn<ChapterReadEventRepo['lockReadPair']>(),
    findReadableChapter: vi.fn<ChapterReadEventRepo['findReadableChapter']>(),
    findLatestRead: vi.fn<ChapterReadEventRepo['findLatestRead']>(),
    getCurrentTime: vi.fn<ChapterReadEventRepo['getCurrentTime']>(),
    createReadEvent: vi.fn<ChapterReadEventRepo['createReadEvent']>(),
    incrementMangaViews: vi.fn<ChapterReadEventRepo['incrementMangaViews']>(),
  };
  const transaction = vi.fn(
    (work: (manager: EntityManager) => Promise<unknown>) => work(manager),
  );

  beforeEach(async () => {
    vi.clearAllMocks();
    repo.findReadableChapter.mockResolvedValue(chapter);
    repo.findLatestRead.mockResolvedValue(null);
    repo.getCurrentTime.mockResolvedValue(now);
    module = await Test.createTestingModule({
      providers: [
        ChapterReadEventService,
        { provide: getDataSourceToken(), useValue: { transaction } },
        { provide: ChapterReadEventRepo, useValue: repo },
      ],
    }).compile();
    service = module.get(ChapterReadEventService);
  });

  afterEach(async () => {
    await module.close();
  });

  it('records a first read and increments views using the same transaction', async () => {
    await expect(service.recordRead(chapter.id, readerKey)).resolves.toEqual({
      counted: true,
    });
    expect(transaction).toHaveBeenCalledOnce();
    expect(repo.lockReadPair).toHaveBeenCalledWith(
      manager,
      chapter.id,
      readerKey,
    );
    expect(repo.lockReadPair.mock.invocationCallOrder[0]).toBeLessThan(
      repo.findLatestRead.mock.invocationCallOrder[0],
    );
    expect(repo.createReadEvent).toHaveBeenCalledWith(
      manager,
      chapter.id,
      readerKey,
      now,
    );
    expect(repo.incrementMangaViews).toHaveBeenCalledWith(
      manager,
      chapter.mangaId,
    );
  });

  it.each([
    [0, false],
    [30 * 60 * 1000 - 1, false],
    [30 * 60 * 1000, true],
    [60 * 60 * 1000, true],
  ])(
    'handles a previous read %i ms ago (counted: %s)',
    async (age, counted) => {
      repo.findLatestRead.mockResolvedValueOnce(
        Object.assign(new ChapterReadEventEntity(), {
          createdAt: new Date(now.getTime() - age),
        }),
      );
      await expect(service.recordRead(chapter.id, readerKey)).resolves.toEqual({
        counted,
      });
      expect(repo.createReadEvent).toHaveBeenCalledTimes(counted ? 1 : 0);
      expect(repo.incrementMangaViews).toHaveBeenCalledTimes(counted ? 1 : 0);
    },
  );

  it('rejects an unavailable chapter without recording a read', async () => {
    repo.findReadableChapter.mockResolvedValueOnce(null);
    await expect(
      service.recordRead(chapter.id, readerKey),
    ).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
      resourceId: chapter.id,
    });
    expect(repo.createReadEvent).not.toHaveBeenCalled();
    expect(repo.incrementMangaViews).not.toHaveBeenCalled();
  });

  it.each(['', '   ', 'x'.repeat(65)])(
    'rejects invalid reader key %j',
    async (key) => {
      await expect(service.recordRead(chapter.id, key)).rejects.toMatchObject({
        status: 400,
      });
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('accepts a reader key of 64 characters', async () => {
    await expect(
      service.recordRead(chapter.id, 'x'.repeat(64)),
    ).resolves.toEqual({
      counted: true,
    });
  });

  it('propagates write errors to abort the transaction', async () => {
    const error = new Error('Database write failed');
    repo.incrementMangaViews.mockRejectedValueOnce(error);
    await expect(service.recordRead(chapter.id, readerKey)).rejects.toBe(error);
  });
});
