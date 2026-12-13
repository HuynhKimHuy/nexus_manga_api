import { open, readdir, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { createChapterBodySchema } from '../../src/modules/chapters/dto/create-chapter.dto.js';
import { inspectCbz } from './cbz-reader.js';
import {
  MAX_CHAPTER_IMAGES,
  MAX_PAGE_BYTES,
  comparePageFilenames,
} from '../../src/modules/chapters/utils/chapter-pages.upload.js';
import { detectImageContentType } from './image-content.js';
import type {
  FolderScan,
  ImportChapter,
  ImportImage,
} from './manga-import.types.js';

export const DEFAULT_MAX_REQUEST_BYTES = 50 * 1024 * 1024;
const imageTypes: Record<string, ImportImage['contentType']> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Retains the Chapter <number> recognition rule from the user's draft scanner.
export function parseChapterNumber(folderName: string): string | null {
  const match = /^(?:chapter\s*)?(\d+(?:\.\d+)?)$/i.exec(folderName.trim());
  if (!match) return null;
  const parsed = createChapterBodySchema.shape.number.safeParse(match[1]);
  return parsed.success ? String(Number(parsed.data)) : null;
}

async function inspectImage(path: string, name: string): Promise<ImportImage> {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size < 1 || info.size > MAX_PAGE_BYTES)
      throw new Error(`${path}: each image must contain 1 byte to 10 MiB`);
    const header = Buffer.alloc(12);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    let contentType: ImportImage['contentType'];
    try {
      contentType = detectImageContentType(header.subarray(0, bytesRead));
    } catch {
      throw new Error(`${path}: expected JPEG, PNG or WebP image content`);
    }
    return {
      path,
      name,
      contentType,
      sizeBytes: info.size,
      modifiedMs: info.mtimeMs,
    };
  } finally {
    await file.close();
  }
}

export async function scanMangaFolder(
  folderPath: string,
  maxRequestBytes = DEFAULT_MAX_REQUEST_BYTES,
): Promise<FolderScan> {
  if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes <= 0)
    throw new Error('Invalid request size limit');
  const path = resolve(folderPath);
  if (!(await stat(path)).isDirectory())
    throw new Error(`${path}: expected a manga directory`);
  const scan: FolderScan = {
    path,
    chapters: [],
    notices: [],
    totalPages: 0,
    totalBytes: 0,
  };
  const numbers = new Map<string, string>();
  const folders: {
    path: string;
    name: string;
    number: string;
    cbz: boolean;
  }[] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const entryPath = join(path, entry.name);
    const cbz = entry.isFile() && extname(entry.name).toLowerCase() === '.cbz';
    if (!entry.isDirectory() && !cbz) {
      scan.notices.push({
        kind: 'ignored-file',
        path: entryPath,
        message: 'Not a chapter directory or CBZ (symlinks are not followed)',
      });
      continue;
    }
    const name = cbz ? entry.name.slice(0, -4) : entry.name;
    const number = parseChapterNumber(name);
    if (number === null) {
      scan.notices.push({
        kind: 'skipped-chapter',
        path: entryPath,
        message: 'Invalid chapter directory or CBZ name',
      });
      continue;
    }
    const duplicate = numbers.get(number);
    if (duplicate)
      throw new Error(
        `${entryPath}: duplicate chapter ${number}; also found at ${duplicate}`,
      );
    numbers.set(number, entryPath);
    folders.push({ path: entryPath, name, number, cbz });
  }
  for (const folder of folders.sort(
    (a, b) => Number(a.number) - Number(b.number),
  )) {
    const chapter: ImportChapter = {
      number: folder.number,
      title: folder.name.trim(),
      path: folder.path,
      images: [],
      sizeBytes: 0,
      requestBytesUpperBound: 0,
    };
    if (folder.cbz) {
      const contents = await inspectCbz(folder.path, maxRequestBytes);
      chapter.images = contents.images;
      chapter.archive = contents.archive;
      scan.notices.push(...contents.notices);
    } else
      for (const entry of await readdir(folder.path, { withFileTypes: true })) {
        const imagePath = join(folder.path, entry.name);
        const contentType = imageTypes[extname(entry.name).toLowerCase()];
        if (!entry.isFile() || !contentType) {
          scan.notices.push({
            kind: 'ignored-file',
            path: imagePath,
            message: 'Not a regular JPEG, PNG or WebP file',
          });
          continue;
        }
        if (chapter.images.length >= MAX_CHAPTER_IMAGES)
          throw new Error(
            `${folder.path}: more than ${MAX_CHAPTER_IMAGES} images exceeds API limit ${MAX_CHAPTER_IMAGES}; this API requires a whole chapter in one request`,
          );
        chapter.images.push(await inspectImage(imagePath, entry.name));
      }
    if (!chapter.images.length) {
      scan.notices.push({
        kind: 'skipped-chapter',
        path: folder.path,
        number: folder.number,
        message: 'Empty chapter: no supported images',
      });
      continue;
    }
    chapter.images.sort(
      (a, b) =>
        comparePageFilenames(a.name, b.name) ||
        comparePageFilenames(
          a.archiveEntry ?? a.name,
          b.archiveEntry ?? b.name,
        ) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
    chapter.sizeBytes = chapter.images.reduce(
      (sum, image) => sum + image.sizeBytes,
      0,
    );
    // Multipart uses short, generated ASCII filenames; this conservatively covers
    // all boundaries, headers and text fields without constructing/reading bodies.
    chapter.requestBytesUpperBound =
      chapter.sizeBytes + chapter.images.length * 2048 + 4096;
    if (chapter.requestBytesUpperBound > maxRequestBytes)
      throw new Error(
        `${folder.path}: request upper bound ${chapter.requestBytesUpperBound} bytes exceeds configured ${maxRequestBytes}; raise --max-request-mib only if the API/proxy permits it`,
      );
    createChapterBodySchema.parse({
      number: chapter.number,
      title: chapter.title,
    });
    scan.chapters.push(chapter);
    scan.totalPages += chapter.images.length;
    scan.totalBytes += chapter.sizeBytes;
  }
  return scan;
}
