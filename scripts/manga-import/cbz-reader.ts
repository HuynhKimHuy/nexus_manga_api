import { lstat, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { crc32 } from 'node:zlib';
import { openPromise } from 'yauzl';
import { MAX_CBZ_BYTES } from '../../src/modules/chapters/utils/chapter-pages.cbz.js';
import {
  MAX_CHAPTER_IMAGES,
  MAX_PAGE_BYTES,
} from '../../src/modules/chapters/utils/chapter-pages.upload.js';
import { detectImageContentType } from './image-content.js';
import type {
  ImportChapter,
  ImportImage,
  ScanNotice,
} from './manga-import.types.js';

const imageTypes: Record<string, ImportImage['contentType']> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Match the backend CBZ rules, but read from disk and stream each entry rather
// than buffering the entire archive and its extracted images in memory.
export async function inspectCbz(
  path: string,
  maxRequestBytes: number,
  destination?: string,
  signal?: AbortSignal,
) {
  const info = await lstat(path);
  if (!info.isFile() || !info.size || info.size > MAX_CBZ_BYTES)
    throw new Error(`${path}: CBZ must contain 1 byte to 100 MiB`);
  const images: ImportImage[] = [];
  const notices: ScanNotice[] = [];
  const names = new Set<string>();
  let totalBytes = 0;
  try {
    const zip = await openPromise(path, {
      lazyEntries: true,
      strictFileNames: true,
    });
    try {
      for await (const entry of zip.eachEntry()) {
        signal?.throwIfAborted();
        const entryPath = `${path}!/${entry.fileName}`;
        if (entry.isEncrypted())
          throw new Error(
            `${entryPath}: password-protected CBZ is unsupported`,
          );
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (mode === 0o120000)
          throw new Error(`${entryPath}: archive symlinks are unsupported`);
        const parts = entry.fileName.split('/');
        let contentType =
          imageTypes[posix.extname(entry.fileName).toLowerCase()];
        if (
          entry.fileName.endsWith('/') ||
          parts.some((part) => part.startsWith('.') || part === '__MACOSX') ||
          !contentType
        ) {
          notices.push({
            kind: 'ignored-file',
            path: entryPath,
            message: 'CBZ directory, hidden file or unsupported image format',
          });
          continue;
        }
        if (names.has(entry.fileName))
          throw new Error(`${entryPath}: duplicate CBZ entry`);
        names.add(entry.fileName);
        if (images.length >= MAX_CHAPTER_IMAGES)
          throw new Error(
            `${path}: more than ${MAX_CHAPTER_IMAGES} images exceeds API limit ${MAX_CHAPTER_IMAGES}`,
          );
        if (
          entry.uncompressedSize < 1 ||
          entry.uncompressedSize > MAX_PAGE_BYTES
        )
          throw new Error(
            `${entryPath}: each image must contain 1 byte to 15 MiB`,
          );
        if (totalBytes + entry.uncompressedSize > MAX_CBZ_BYTES)
          throw new Error(`${entryPath}: extracted CBZ images exceed 100 MiB`);
        if (
          totalBytes +
            entry.uncompressedSize +
            (images.length + 1) * 2048 +
            4096 >
          maxRequestBytes
        )
          throw new Error(
            `${path}: request upper bound exceeds configured ${maxRequestBytes} bytes`,
          );
        // Always use generated local names, never an archive-supplied path.
        const outputPath = destination
          ? join(destination, `${images.length}.image`)
          : entryPath;
        const output = destination
          ? await open(outputPath, 'wx', 0o600)
          : undefined;
        const header = Buffer.alloc(12);
        let headerBytes = 0;
        let size = 0;
        let checksum = 0;
        try {
          const stream = await zip.openReadStreamPromise(entry);
          for await (const chunk of stream) {
            signal?.throwIfAborted();
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += buffer.length;
            if (size > MAX_PAGE_BYTES || totalBytes + size > MAX_CBZ_BYTES)
              throw new Error(
                `${entryPath}: extracted image size limit exceeded`,
              );
            if (headerBytes < header.length)
              headerBytes += buffer.copy(
                header,
                headerBytes,
                0,
                header.length - headerBytes,
              );
            checksum = crc32(buffer, checksum);
            if (output) await output.writeFile(buffer);
          }
          if (size !== entry.uncompressedSize || checksum !== entry.crc32)
            throw new Error(
              `${entryPath}: corrupted image (size or CRC mismatch)`,
            );
          try {
            contentType = detectImageContentType(
              header.subarray(0, headerBytes),
            );
          } catch {
            throw new Error(
              `${entryPath}: expected JPEG, PNG or WebP image content`,
            );
          }
        } finally {
          await output?.close();
        }
        totalBytes += size;
        images.push({
          path: outputPath,
          name: posix.basename(entry.fileName),
          archiveEntry: entry.fileName,
          contentType,
          sizeBytes: size,
          modifiedMs: destination
            ? (await lstat(outputPath)).mtimeMs
            : info.mtimeMs,
        });
      }
    } finally {
      zip.close();
    }
    const after = await lstat(path);
    if (
      !after.isFile() ||
      after.size !== info.size ||
      after.mtimeMs !== info.mtimeMs
    )
      throw new Error(`${path}: CBZ changed during scan; scan again`);
    return {
      images,
      notices,
      archive: { sizeBytes: info.size, modifiedMs: info.mtimeMs },
    };
  } catch (error) {
    throw new Error(
      `${path}: ${error instanceof Error ? error.message : 'Invalid or unsupported CBZ'}`,
    );
  }
}

export async function withChapterImages<T>(
  chapter: ImportChapter,
  maxRequestBytes: number,
  signal: AbortSignal | undefined,
  work: (chapter: ImportChapter) => Promise<T>,
): Promise<T> {
  if (!chapter.archive) return work(chapter);
  signal?.throwIfAborted();
  const info = await lstat(chapter.path);
  if (
    !info.isFile() ||
    info.size !== chapter.archive.sizeBytes ||
    info.mtimeMs !== chapter.archive.modifiedMs
  )
    throw new Error(`${chapter.path}: CBZ changed since preflight; scan again`);
  const destination = await mkdtemp(join(tmpdir(), 'nexus-manga-cbz-'));
  try {
    const extracted = await inspectCbz(
      chapter.path,
      maxRequestBytes,
      destination,
      signal,
    );
    const byEntry = new Map(
      extracted.images.map((image) => [image.archiveEntry, image]),
    );
    const images = chapter.images.map((image) => {
      const actual = byEntry.get(image.archiveEntry);
      if (
        !actual ||
        actual.sizeBytes !== image.sizeBytes ||
        actual.contentType !== image.contentType
      )
        throw new Error(`${image.path}: CBZ contents changed since preflight`);
      return actual;
    });
    if (extracted.images.length !== images.length)
      throw new Error(`${chapter.path}: CBZ contents changed since preflight`);
    return await work({ ...chapter, archive: undefined, images });
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
}
