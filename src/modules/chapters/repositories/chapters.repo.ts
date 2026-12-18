import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type DeleteResult, type UpdateResult } from 'typeorm';
import { Chapters, type ChapterStatus } from '../entities/chapters.entity.js';
import type { CreateChapterDto } from '../dto/create-chapter.dto.js';
import type { UpdateChapterDto } from '../dto/update-chapter.dto.js';
import type { StoredPage } from '../types/chapter-page.type.js';
import { Mangas } from '../../mangas/entities/mangas.entity.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';

@Injectable()
export class ChapterRepo {
  constructor(
    @InjectRepository(Chapters)
    private readonly chapterRepo: Repository<Chapters>,
  ) {}

  async create(dto: CreateChapterDto): Promise<Chapters> {
    const chapter = this.chapterRepo.create(dto);
    return this.chapterRepo.save(chapter);
  }

  findByNumber(mangaId: string, number: string): Promise<Chapters | null> {
    return this.chapterRepo.findOneBy({ mangaId, number });
  }

  async createWithPages(
    dto: CreateChapterDto,
    id: string,
    pages: StoredPage[],
  ): Promise<Chapters> {
    return this.chapterRepo.manager.transaction(async (manager) => {
      const manga = await manager.findOne(Mangas, {
        where: { id: dto.mangaId },
        // Serialize publications before taking chapter locks, as manga deletion does.
        lock: { mode: 'pessimistic_write' },
      });
      if (!manga)
        throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
          resourceId: dto.mangaId,
        });
      const chapter = await manager.save(
        Chapters,
        manager.create(Chapters, { ...dto, id, status: 'published' }),
      );
      for (const page of pages) {
        await manager.query(
          "INSERT INTO tbl_chapter_pages (id, chapter_id, page_number, object_key, content_type, size_bytes, upload_status) VALUES ($1,$2,$3,$4,$5,$6,'ready')",
          [
            page.id,
            id,
            page.pageNumber,
            page.objectKey,
            page.contentType,
            page.sizeBytes,
          ],
        );
      }
      await manager.update(Mangas, dto.mangaId, {
        updatedAt: () => 'clock_timestamp()',
      });
      return chapter;
    });
  }

  async findAll(): Promise<Chapters[]> {
    return this.chapterRepo.find({
      order: { mangaId: 'ASC', number: 'ASC' },
    });
  }

  async findById(id: string): Promise<Chapters | null> {
    return this.chapterRepo.findOneBy({ id });
  }

  async findByMangaId(mangaId: string): Promise<Chapters[]> {
    return this.chapterRepo.find({
      where: { mangaId },
      order: { number: 'ASC' },
    });
  }

  async findPaginated(
    mangaId: string,
    page: number,
    limit: number,
    status?: ChapterStatus,
    includeDrafts = false,
  ): Promise<{ data: Chapters[]; total: number }> {
    if (!includeDrafts && status === 'draft') return { data: [], total: 0 };
    const visibleStatus = includeDrafts ? status : 'published';
    const [data, total] = await this.chapterRepo.findAndCount({
      where:
        visibleStatus === undefined
          ? { mangaId }
          : { mangaId, status: visibleStatus },
      order: { number: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async updateById(id: string, dto: UpdateChapterDto): Promise<UpdateResult> {
    if (dto.status === 'published') {
      return this.chapterRepo.manager.transaction(async (manager) => {
        const existing = await manager.findOne(Chapters, { where: { id } });
        if (!existing) return { affected: 0, raw: [], generatedMaps: [] };
        // Match the manga -> chapter lock order used by creation and deletion.
        await manager.findOne(Mangas, {
          where: { id: existing.mangaId },
          lock: { mode: 'pessimistic_write' },
        });
        const chapter = await manager.findOne(Chapters, {
          where: { id, mangaId: existing.mangaId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!chapter) return { affected: 0, raw: [], generatedMaps: [] };
        const pages: { page_number: number; upload_status: string }[] =
          await manager.query(
            'SELECT page_number, upload_status FROM tbl_chapter_pages WHERE chapter_id = $1 ORDER BY page_number ASC',
            [id],
          );
        if (
          !pages.length ||
          pages.some(
            (page, index) =>
              page.page_number !== index + 1 || page.upload_status !== 'ready',
          )
        ) {
          throw new BadRequestException(
            'Publish requires ready pages numbered consecutively from 1.',
          );
        }
        const result = await manager.update(Chapters, id, dto);
        if (chapter.status !== 'published') {
          await manager.update(Mangas, dto.mangaId ?? chapter.mangaId, {
            updatedAt: () => 'clock_timestamp()',
          });
        }
        return result;
      });
    }
    return this.chapterRepo.update(id, dto);
  }

  async deleteById(
    id: string,
  ): Promise<DeleteResult & { objectKeys?: string[] }> {
    return this.chapterRepo.manager.transaction(async (manager) => {
      const chapter = await manager.findOne(Chapters, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!chapter) return { affected: 0, raw: [], objectKeys: [] };
      const pages: { objectKey: string }[] = await manager.query(
        'WITH removed AS (DELETE FROM tbl_chapter_pages WHERE chapter_id = $1 RETURNING object_key) SELECT object_key AS "objectKey" FROM removed',
        [id],
      );
      const result = await manager.delete(Chapters, id);
      return Object.assign(result, {
        objectKeys: pages.map((page) => page.objectKey),
      });
    });
  }
}
