import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  truncate,
  symlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseChapterNumber, scanMangaFolder } from './folder-scanner.js';
import { runUploadQueue } from './upload-queue.js';

const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bulk-scanner-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
async function image(chapter: string, filename = '1.png', body = png) {
  await mkdir(join(root, chapter), { recursive: true });
  const path = join(root, chapter, filename);
  await writeFile(path, body);
  return path;
}

describe('chapter numbers', () => {
  it.each([
    ['1', '1'],
    ['001', '1'],
    ['Chapter 1', '1'],
    ['Chapter 1.5', '1.5'],
    ['CHAPTER 001.50', '1.5'],
    [' chapter 2 ', '2'],
    ['999999.99', '999999.99'],
  ])('normalizes %s to %s', (name, number) => {
    expect(parseChapterNumber(name)).toBe(number);
  });
  it.each([
    'Chapter 0',
    'Chapter 1.001',
    '1000000',
    'Chapter -1',
    'Chapter 1 extra',
    'Volume 1',
    'Chapter 1e2',
  ])('rejects %s', (name) => {
    expect(parseChapterNumber(name)).toBeNull();
  });
});

describe('folder scanner', () => {
  it('sorts chapter numbers and image filenames naturally', async () => {
    await image('Chapter 10');
    await image('Chapter 2.5');
    for (const name of ['10.png', '2.png', '1.png']) await image('001', name);
    const scan = await scanMangaFolder(root);
    expect(scan.chapters.map((c) => c.number)).toEqual(['1', '2.5', '10']);
    expect(scan.chapters[0].images.map((p) => p.name)).toEqual([
      '1.png',
      '2.png',
      '10.png',
    ]);
    expect(scan.totalPages).toBe(5);
    expect(scan.totalBytes).toBe(5 * png.length);
    expect(scan.chapters[0].images[0]).toMatchObject({
      sizeBytes: 12,
      contentType: 'image/png',
      path: join(root, '001', '1.png'),
    });
  });
  it('rejects chapter aliases before any upload and names both paths', async () => {
    await image('01');
    await image('Chapter 1.00');
    await expect(scanMangaFolder(root)).rejects.toThrow(
      /duplicate chapter 1; also found/,
    );
  });
  it('reports empty/invalid chapters, unknown files and symlinks', async () => {
    await image('1');
    await mkdir(join(root, 'Chapter 2'));
    await mkdir(join(root, 'not-a-chapter'));
    await writeFile(join(root, 'cover.png'), png);
    await writeFile(join(root, '1', 'ComicInfo.xml'), '<xml/>');
    await symlink(join(root, '1', '1.png'), join(root, '1', '2.png'));
    const scan = await scanMangaFolder(root);
    expect(scan.chapters).toHaveLength(1);
    expect(scan.totalPages).toBe(1);
    expect(
      scan.notices.filter((n) => n.kind === 'skipped-chapter'),
    ).toHaveLength(2);
    expect(scan.notices.filter((n) => n.kind === 'ignored-file')).toHaveLength(
      3,
    );
  });
  it('accepts JPEG and WebP signatures', async () => {
    await image('1', '1.JPG', Buffer.from([255, 216, 255, 0]));
    await image('1', '2.webp', Buffer.from('RIFF0000WEBP'));
    expect(
      (await scanMangaFolder(root)).chapters[0].images.map(
        (i) => i.contentType,
      ),
    ).toEqual(['image/jpeg', 'image/webp']);
  });
  it('detects PNG and WebP content saved with JPG extensions', async () => {
    await image('1', '1.JPG', png);
    await image('1', '2.jpg', Buffer.from('RIFF0000WEBP'));
    const scan = await scanMangaFolder(root);
    expect(scan.chapters[0].images.map((image) => image.contentType)).toEqual([
      'image/png',
      'image/webp',
    ]);
  });
  it('rejects unsupported image content with the full path', async () => {
    const path = await image('1', '1.jpg', Buffer.from('not an image'));
    await expect(scanMangaFolder(root)).rejects.toThrow(path);
  });
  it('rejects empty and oversized images without reading their entire content', async () => {
    const path = await image('1', '1.png', Buffer.alloc(0));
    await expect(scanMangaFolder(root)).rejects.toThrow('1 byte to 10 MiB');
    await truncate(path, 10 * 1024 * 1024 + 1);
    await expect(scanMangaFolder(root)).rejects.toThrow('1 byte to 10 MiB');
  });
  it('rejects more than 100 images and per-request limit violations', async () => {
    for (let n = 1; n <= 101; n++) await image('1', `${n}.png`);
    await expect(scanMangaFolder(root)).rejects.toThrow('API limit 100');
    await rm(join(root, '1', '101.png'));
    await expect(scanMangaFolder(root, 1024)).rejects.toThrow(
      'request upper bound',
    );
  });
  it('rejects a non-directory input', async () => {
    const path = await image('1');
    await expect(scanMangaFolder(path)).rejects.toThrow(
      'expected a manga directory',
    );
  });
});

describe('bounded upload queue', () => {
  it('runs only two workers concurrently and preserves input order', async () => {
    let active = 0;
    let peak = 0;
    const results = await runUploadQueue([1, 2, 3, 4, 5], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((done) => setTimeout(done, 2));
      active--;
      return n * 2;
    });
    expect(peak).toBe(2);
    expect(results).toEqual([2, 4, 6, 8, 10]);
  });
  it('settles in-flight work before propagating an unexpected failure', async () => {
    let finished = false;
    await expect(
      runUploadQueue([1, 2, 3], 2, async (n) => {
        if (n === 1) throw new Error('unexpected');
        await new Promise((done) => setTimeout(done, 5));
        finished = true;
      }),
    ).rejects.toThrow('unexpected');
    expect(finished).toBe(true);
  });
  it.each([0, 9, 1.5])('rejects concurrency %s', async (concurrency) => {
    await expect(
      runUploadQueue([], concurrency, async () => {}),
    ).rejects.toThrow('Concurrency');
  });
});
