import { PayloadTooLargeException } from '@nestjs/common';
import type { Request } from 'express';
import type { StorageEngine } from 'multer';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

// Multer's per-file limit alone does not bound the memory used by a request.
export function boundedMemoryStorage(
  maxBytes = MAX_UPLOAD_BYTES,
): StorageEngine {
  const totals = new WeakMap<Request, number>();
  return {
    _handleFile(req, file, callback) {
      const chunks: Buffer[] = [];
      let size = 0;
      let finished = false;
      file.stream.on('data', (chunk: Buffer) => {
        if (finished) return;
        const total = (totals.get(req) ?? 0) + chunk.length;
        totals.set(req, total);
        if (total > maxBytes) {
          finished = true;
          chunks.length = 0;
          callback(
            new PayloadTooLargeException(
              'Combined images exceed the request size limit.',
            ),
          );
          return;
        }
        size += chunk.length;
        chunks.push(chunk);
      });
      file.stream.on('end', () => {
        if (finished) return;
        finished = true;
        callback(null, { buffer: Buffer.concat(chunks), size });
      });
      file.stream.on('error', (error: Error) => {
        if (finished) return;
        finished = true;
        chunks.length = 0;
        callback(error);
      });
    },
    _removeFile(_req, file, callback) {
      delete (file as Partial<Express.Multer.File>).buffer;
      callback(null);
    },
  };
}
