import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { ChapterReadEventRepo } from '../repositories/chapter-read-envent.js';

const READ_COOLDOWN_MS = 30 * 60 * 1000;

@Injectable()
export class ChapterReadEventService {
  constructor(
    @InjectDataSource()
    private readonly db: DataSource,
    private readonly readRepo: ChapterReadEventRepo,
  ) {}

  async recordRead(
    chapterId: string,
    readerKey: string,
    mangaId?: string,
  ): Promise<{ counted: boolean }> {
    if (!readerKey.trim() || readerKey.length > 64) {
      throw new BadRequestException(
        'Reader key must contain 1 to 64 characters.',
      );
    }

    return this.db.transaction(async (manager) => {
      await this.readRepo.lockReadPair(manager, chapterId, readerKey);

      const chapter = await this.readRepo.findReadableChapter(
        manager,
        chapterId,
      );
      if (!chapter || (mangaId !== undefined && chapter.mangaId !== mangaId)) {
        throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
          resourceId: chapterId,
        });
      }

      const latestRead = await this.readRepo.findLatestRead(
        manager,
        chapterId,
        readerKey,
      );
      const now = await this.readRepo.getCurrentTime(manager);
      if (
        latestRead &&
        now.getTime() - latestRead.createdAt.getTime() < READ_COOLDOWN_MS
      ) {
        return { counted: false };
      }

      await this.readRepo.createReadEvent(manager, chapterId, readerKey, now);
      await this.readRepo.incrementMangaViews(manager, chapter.mangaId);
      return { counted: true };
    });
  }
}
