import { traceUploadStage } from '../../../common/diagnostics/upload-stage.js';
import { uploadPreparedPages } from '../utils/chapter-pages.storage.js';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { R2StorageService } from '../../storage/r2-storage-service.js';
import { ChapterPagesRepo } from '../repositories/chapter-pages.repo.js';
import { preparePages } from '../utils/chapter-pages.upload.js';
import type { PageResponse } from '../dto/page-response.dto.js';
import type { PageImage } from '../types/chapter-page.type.js';
import { readCbz } from '../utils/chapter-pages.cbz.js';

@Injectable()
export class ChapterPagesService {
  private readonly logger = new Logger(ChapterPagesService.name);

  constructor(
    private readonly pagesRepo: ChapterPagesRepo,
    private readonly storage: R2StorageService,
  ) {}

  async upload(
    mangaId: string,
    chapterId: string,
    pageNumber: number,
    file?: Express.Multer.File,
  ): Promise<PageResponse> {
    if (!file) throw new BadRequestException('image file is required.');
    const { pages } = await this.uploadBatch(mangaId, chapterId, pageNumber, [
      file,
    ]);
    return pages[0];
  }

  async uploadBatch(
    mangaId: string,
    chapterId: string,
    startPage: number,
    files: PageImage[] = [],
  ): Promise<{ pages: PageResponse[] }> {
    const prepared = preparePages(chapterId, startPage, files);
    await traceUploadStage(`chapterId=${chapterId}`, 'db-check-pages', () =>
      this.pagesRepo.assertAvailable(
        mangaId,
        chapterId,
        startPage,
        startPage + files.length - 1,
      ),
    );

    const attemptedKeys: string[] = [];
    let saving = false;
    try {
      // R2 calls stay outside the database transaction.
      const uploaded = await uploadPreparedPages(
        prepared,
        this.storage,
        attemptedKeys,
        `chapterId=${chapterId}`,
      );
      saving = true;
      await traceUploadStage(`chapterId=${chapterId}`, 'db-save-pages', () =>
        this.pagesRepo.saveBatch(mangaId, chapterId, uploaded),
      );
      return {
        pages: uploaded.map(({ objectKey: _objectKey, ...page }) => page),
      };
    } catch (error) {
      // A lost COMMIT response does not prove rollback. Keep objects once the
      // database write starts so a committed page never loses its image.
      if (!saving)
        await traceUploadStage(`chapterId=${chapterId}`, 'r2-cleanup', () =>
          this.cleanup(attemptedKeys),
        );
      else
        this.logger.error(
          `Page save failed; retained R2 objects: ${attemptedKeys.join(', ')}`,
        );
      throw error;
    }
  }

  async list(
    mangaId: string,
    chapterId: string,
    includeDrafts = false,
  ): Promise<PageResponse[]> {
    const pages = await this.pagesRepo.list(mangaId, chapterId, includeDrafts);
    return pages.map(({ objectKey, ...page }) => ({
      ...page,
      sizeBytes: Number(page.sizeBytes),
      url: this.storage.getPublicUrl(objectKey),
    }));
  }

  async importCbz(
    mangaId: string,
    chapterId: string,
    startPage: number,
    archive?: Express.Multer.File,
  ) {
    const images = await traceUploadStage(
      `chapterId=${chapterId}`,
      'cbz-extract',
      () => readCbz(archive),
    );
    return this.uploadBatch(mangaId, chapterId, startPage, images);
  }

  private async cleanup(keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.deleteObject(key);
      } catch {
        this.logger.error('Failed to clean up chapter page: ' + key);
      }
    }
  }
}
