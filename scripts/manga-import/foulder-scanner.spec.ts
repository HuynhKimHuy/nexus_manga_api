import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanMangaFolder } from '../manga-import /foulder.scanner.js';

it('returns ChapterImport objects with normalized numbers and ordered image paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'draft-manga-scanner-'));
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  try {
    for (const chapter of ['Chapter 10', 'Chapter 001.50']) {
      await mkdir(join(root, chapter));
      for (const name of ['10.png', '2.png', '1.png']) {
        await writeFile(join(root, chapter, name), png);
      }
    }
    await mkdir(join(root, 'Chapter 3'));
    await writeFile(join(root, 'cover.png'), png);
    await expect(scanMangaFolder(root)).resolves.toEqual(
      [
        { number: '1.5', title: 'Chapter 001.50' },
        { number: '10', title: 'Chapter 10' },
      ].map((chapter) => ({
        ...chapter,
        images: ['1.png', '2.png', '10.png'].map((name) =>
          join(root, chapter.title, name),
        ),
      })),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
