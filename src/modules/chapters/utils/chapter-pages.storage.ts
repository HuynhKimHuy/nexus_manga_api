import { traceUploadStage } from '../../../common/diagnostics/upload-stage.js';
import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { runWorkerPool } from '../../../common/concurrency/worker.pool.js';
import type { R2StorageService } from '../../storage/r2-storage-service.js';
import type { StoredPage } from '../types/chapter-page.type.js';
import type { preparePages } from './chapter-pages.upload.js';

// Bound outbound requests per chapter instead of serializing every R2 round trip.
export const PAGE_UPLOAD_CONCURRENCY = 8;
const logger = new Logger('ChapterPageUpload');

export async function uploadPreparedPages(
  pages: ReturnType<typeof preparePages>,
  storage: Pick<R2StorageService, 'uploadObject'>,
  attemptedKeys: string[],
  context = `uploadId=${randomUUID()}`,
): Promise<StoredPage[]> {
  // The pool preserves input order and settles active PUTs before propagating
  // a failure, so callers can safely clean every attempted object afterward.
  let completed = 0;
  let bytesUploaded = 0;
  const active = new Set<number>();
  const totalBytes = pages.reduce(
    (sum, page) => sum + page.file.buffer.length,
    0,
  );
  return traceUploadStage(
    context,
    'r2-upload',
    () =>
      runWorkerPool(pages, PAGE_UPLOAD_CONCURRENCY, async (page) => {
        attemptedKeys.push(page.objectKey);
        active.add(page.pageNumber);
        try {
          const url = await storage.uploadObject(
            page.objectKey,
            page.file.buffer,
            page.contentType,
          );
          completed++;
          bytesUploaded += page.file.buffer.length;
          return {
            id: randomUUID(),
            pageNumber: page.pageNumber,
            objectKey: page.objectKey,
            contentType: page.contentType,
            sizeBytes: page.file.buffer.length,
            url,
          };
        } catch (error) {
          logger.error(
            `upload.page.failed ${context} pageNumber=${page.pageNumber}`,
          );
          throw error;
        } finally {
          active.delete(page.pageNumber);
        }
      }),
    () =>
      `completed=${completed}/${pages.length} bytesUploaded=${bytesUploaded}/${totalBytes} activePages=${[...active].join(',') || 'none'}`,
  );
}
