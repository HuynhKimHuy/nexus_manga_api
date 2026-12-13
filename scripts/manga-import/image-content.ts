import { validateImage } from '../../src/modules/chapters/utils/chapter-pages.upload.js';
import type { ImportImage } from './manga-import.types.js';

// Downloaders can save PNG/WebP pages with a .jpg extension. Use the same
// signature checks as the API, but derive the MIME type from the actual bytes.
export function detectImageContentType(
  header: Buffer,
): ImportImage['contentType'] {
  for (const contentType of [
    'image/jpeg',
    'image/png',
    'image/webp',
  ] as const) {
    try {
      validateImage({
        originalname: '',
        mimetype: contentType,
        buffer: header,
      });
      return contentType;
    } catch {
      // Try the next supported signature.
    }
  }
  throw new Error('Expected JPEG, PNG or WebP image content');
}
