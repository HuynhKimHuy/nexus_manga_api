import { validateImage } from '../../src/modules/chapters/utils/chapter-pages.upload.js';
import type { ImportImage } from './manga-import.types.js';

// Downloaders can save PNG/WebP pages with a .jpg extension. Use the same
// signature checks as the API, but derive the MIME type from the actual bytes.
export function detectImageContentType(
  header: Buffer,
): ImportImage['contentType'] {
  return validateImage({ originalname: '', mimetype: '', buffer: header });
}
