import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PageImage } from '../types/chapter-page.type.js';

// PostgreSQL page_number is an integer; this is a storage bound, not a batch limit.
export const MAX_PAGE_NUMBER = 2_147_483_647;
export const MAX_PAGE_BYTES = 15 * 1024 * 1024;
export const MAX_CHAPTER_IMAGES = 100;

const filenameOrder = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

export function comparePageFilenames(a: string, b: string): number {
  return filenameOrder.compare(a, b);
}

export function preparePages(
  chapterId: string,
  startPage: number,
  files: PageImage[],
) {
  if (!files.length) throw new BadRequestException('Send at least one image.');
  if (
    !Number.isSafeInteger(startPage) ||
    startPage < 1 ||
    startPage + files.length - 1 > MAX_PAGE_NUMBER
  ) {
    throw new BadRequestException(
      'Page numbers must be positive PostgreSQL integers.',
    );
  }
  return (
    [...files]
      // Filenames may start anywhere and skip numbers (3, 5, 12).
      // pageNumber is the reading position, not the number in the filename.
      .sort((a, b) => comparePageFilenames(a.originalname, b.originalname))
      .map((file, index) => ({
        file,
        pageNumber: startPage + index,
        contentType: validateImage(file),
        objectKey:
          'chapters/' +
          chapterId +
          '/' +
          (startPage + index) +
          '-' +
          randomUUID(),
      }))
  );
}

export function validateImage(
  file: PageImage,
): 'image/jpeg' | 'image/png' | 'image/webp' {
  const buffer = file.buffer;
  let contentType: 'image/jpeg' | 'image/png' | 'image/webp' | undefined;
  if (buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
    contentType = 'image/jpeg';
  } else if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    contentType = 'image/png';
  } else if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    contentType = 'image/webp';
  }
  // The bytes are authoritative. Browsers and archive tools can label a real
  // JPEG as application/octet-stream or image/jpg, which should not reject it.
  if (!contentType)
    throw new BadRequestException('Expected JPEG, PNG or WebP image content.');
  return contentType;
}
