import { randomUUID } from 'node:crypto';
import { runWorkerPool } from '../../../common/concurrency/worker.pool.js';
import type { R2StorageService } from '../../storage/r2-storage-service.js';
import type { StoredPage } from '../types/chapter-page.type.js';
import type { preparePages } from './chapter-pages.upload.js';

// Bound outbound requests per chapter instead of serializing every R2 round trip.
export const PAGE_UPLOAD_CONCURRENCY = 8;

export async function uploadPreparedPages(
  pages: ReturnType<typeof preparePages>,
  storage: Pick<R2StorageService, 'uploadObject'>,
  attemptedKeys: string[],
): Promise<StoredPage[]> {
  // The pool preserves input order and settles active PUTs before propagating
  // a failure, so callers can safely clean every attempted object afterward.
  return runWorkerPool(pages, PAGE_UPLOAD_CONCURRENCY, async (page) => {
    attemptedKeys.push(page.objectKey);
    const url = await storage.uploadObject(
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
  });
}
