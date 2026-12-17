import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { R2StorageService } from '../../storage/r2-storage-service.js';
import { MAX_PAGE_BYTES, preparePages } from '../utils/chapter-pages.upload.js';
import type { PageImage, StoredPage } from '../types/chapter-page.type.js';
import { QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { MangaRepo } from '../../mangas/repositories/mangas.repo.js';
import type { Chapters, ChapterStatus } from '../entities/chapters.entity.js';
import type { CreateChapterDto } from '../dto/create-chapter.dto.js';
import type { UpdateChapterDto } from '../dto/update-chapter.dto.js';
import { ChapterRepo } from '../repositories/chapters.repo.js';
import { runWorkerPool } from '../../../common/concurrency/worker.pool.js';

@Injectable()
export class ChapterService {
  private readonly logger = new Logger(ChapterService.name);
  constructor(
    private readonly chapterRepo: ChapterRepo,
    private readonly mangaRepo: MangaRepo,
    private readonly storage: R2StorageService,
  ) { }

  async findAll(): Promise<Chapters[]> {
    return this.chapterRepo.findAll();
  }

  async findById(id: string): Promise<Chapters> {
    const chapter = await this.chapterRepo.findById(id);
    if (!chapter) {
      throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
        resourceId: id,
      });
    }
    return chapter;
  }

  async findByMangaId(mangaId: string): Promise<Chapters[]> {
    const manga = await this.mangaRepo.findById(mangaId);
    if (!manga) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: mangaId,
      });
    }
    return this.chapterRepo.findByMangaId(mangaId);
  }

  async findPaginated(
    mangaId: string,
    page: number,
    limit: number,
    status?: ChapterStatus,
    includeDrafts = false,
  ): Promise<{
    data: Chapters[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const manga = await this.mangaRepo.findById(mangaId);
    if (!manga) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: mangaId,
      });
    }
    const { data, total } = await this.chapterRepo.findPaginated(
      mangaId,
      page,
      limit,
      status,
      includeDrafts,
    );
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async createChapter(
    dto: CreateChapterDto,
    files: PageImage[] = [],
  ): Promise<Chapters> {
    if (dto.status === 'draft') {
      throw new BadRequestException(
        'New chapters are published immediately; send images with the chapter body.',
      );
    }
    const manga = await this.mangaRepo.findById(dto.mangaId);
    if (!manga) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: dto.mangaId,
      });
    }

    const chapterId = randomUUID();
    if (
      files.some(
        (file) => !file.buffer.length || file.buffer.length > MAX_PAGE_BYTES,
      )
    )
      throw new BadRequestException(
        'Each image must contain 1 byte to 15 MiB.',
      );
    const prepared = preparePages(chapterId, 1, files);
    if (await this.chapterRepo.findByNumber(dto.mangaId, dto.number))
      throw new BusinessException(ErrorCode.CHAPTER_NUMBER_ALREADY_EXISTS);
    const attempted: string[] = [];
    const uploaded: StoredPage[] = [];
    let saving = false;
    try {
      const uploaded = await runWorkerPool(
        prepared,
        4,
        async (page): Promise<StoredPage> => {
          attempted.push(page.objectKey);

          const url = await this.storage.uploadObject(
            page.objectKey,
            page.file.buffer,
            page.contentType,
          );

          return {
            id: randomUUID(),
            pageNumber: page.pageNumber,
            objectKey: page.objectKey,
            contentType: page.contentType,
            sizeBytes: page.file.buffer.length,
            url,
          };
        },
      );
      saving = true;
      return await this.chapterRepo.createWithPages(
        { ...dto, status: 'published' },
        chapterId,
        uploaded,
      );
    } catch (error) {
      // Before any DB write, these unique keys cannot be referenced. A failed COMMIT
      // can have an unknown outcome, so retain objects once saving has started.
      if (!saving) {
        for (const key of attempted) {
          try {
            await this.storage.deleteObject(key);
          } catch {
            this.logger.error(`Failed to clean up chapter image: ${key}`);
          }
        }
      } else {
        this.logger.error(
          `Chapter save failed; retained R2 objects: ${attempted.join(', ')}`,
        );
      }
      if (!(error instanceof QueryFailedError)) {
        throw error;
      }

      const { code, constraint } = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (code === '23505' && constraint === 'uq_chapters_manga_number') {
        throw new BusinessException(ErrorCode.CHAPTER_NUMBER_ALREADY_EXISTS, {
          cause: error,
        });
      }
      if (code === '23503' && constraint === 'fk_chapters_manga') {
        throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
          resourceId: dto.mangaId,
          cause: error,
        });
      }
      throw error;
    }
  }

  async updateById(id: string, dto: UpdateChapterDto): Promise<Chapters> {
    const chapter = await this.findById(id);
    if (Object.keys(dto).length === 0) {
      return chapter;
    }
    if (dto.mangaId !== undefined && dto.mangaId !== chapter.mangaId) {
      const manga = await this.mangaRepo.findById(dto.mangaId);
      if (!manga) {
        throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
          resourceId: dto.mangaId,
        });
      }
    }

    try {
      const result = await this.chapterRepo.updateById(id, dto);
      if (result.affected === 0) {
        throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
          resourceId: id,
        });
      }
    } catch (error) {
      if (!(error instanceof QueryFailedError)) {
        throw error;
      }

      const { code, constraint } = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (code === '23505' && constraint === 'uq_chapters_manga_number') {
        throw new BusinessException(ErrorCode.CHAPTER_NUMBER_ALREADY_EXISTS, {
          resourceId: id,
          cause: error,
        });
      }
      if (code === '23503' && constraint === 'fk_chapters_manga') {
        throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
          resourceId: dto.mangaId ?? chapter.mangaId,
          cause: error,
        });
      }
      throw error;
    }
    return this.findById(id);
  }

  async deleteById(id: string): Promise<void> {
    const result = await this.chapterRepo.deleteById(id);
    if (result.affected === 0) {
      throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
        resourceId: id,
      });
    }
    for (const key of result.objectKeys ?? []) {
      try {
        if (!(await this.mangaRepo.isPageReferenced(key)))
          await this.storage.deleteObject(key);
      } catch {
        this.logger.error(`Chapter deleted; R2 page cleanup failed: ${key}`);
      }
    }
  }
}
