import type { ChapterImport } from './manga.import.type.js';
import { scanMangaFolder as scanFolder } from '../manga-import/folder-scanner.js';

// Keep the draft ChapterImport contract while sharing validation and ordering
// with the CLI scanner.
export async function scanMangaFolder(
  folderPath: string,
): Promise<ChapterImport[]> {
  const scan = await scanFolder(folderPath);
  return scan.chapters.map((chapter) => ({
    number: chapter.number,
    title: chapter.title,
    images: chapter.images.map((image) => image.path),
  }));
}
