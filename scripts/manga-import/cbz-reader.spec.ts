import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { vi } from 'vitest';
import { makeCbz, pagePng } from '../../test/fixtures/cbz.js';
import {
  scanMangaFolder,
  DEFAULT_MAX_REQUEST_BYTES,
} from './folder-scanner.js';
import { withChapterImages } from './cbz-reader.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bulk-cbz-test-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
async function archive(
  entries = [{ name: '1.png', data: pagePng }],
  name = 'Chapter 1.cbz',
) {
  const path = join(root, name);
  await writeFile(path, makeCbz(entries));
  return path;
}

it('scans mixed folders and CBZ with decimal chapters, nested images and natural ordering', async () => {
  await archive(
    [
      { name: 'pages/10.png', data: pagePng },
      { name: 'pages/2.png', data: pagePng },
      { name: 'ComicInfo.xml', data: Buffer.from('<xml/>') },
      { name: '__MACOSX/1.png', data: pagePng },
    ],
    'Chapter 001.50.CBZ',
  );
  await mkdir(join(root, 'Chapter 2'));
  await writeFile(join(root, 'Chapter 2', '1.png'), pagePng);
  const scan = await scanMangaFolder(root);
  expect(scan.chapters.map((chapter) => chapter.number)).toEqual(['1.5', '2']);
  expect(scan.chapters[0].title).toBe('Chapter 001.50');
  expect(scan.chapters[0].images.map((image) => image.archiveEntry)).toEqual([
    'pages/2.png',
    'pages/10.png',
  ]);
  expect(scan.totalPages).toBe(3);
  expect(scan.totalBytes).toBe(pagePng.length * 3);
  expect(scan.notices).toHaveLength(2);
});

it.each(['Chapter 1', '01.cbz'])(
  'rejects a chapter number shared by CBZ and %s before reading archives',
  async (duplicate) => {
    await writeFile(join(root, 'Chapter 1.cbz'), 'not even a ZIP');
    if (duplicate.endsWith('.cbz')) await archive(undefined, duplicate);
    else await mkdir(join(root, duplicate));
    await expect(scanMangaFolder(root)).rejects.toThrow('duplicate chapter 1');
  },
);

it('reports an empty archive and invalid CBZ chapter name', async () => {
  await archive([{ name: 'ComicInfo.xml', data: Buffer.from('<xml/>') }]);
  await archive(undefined, 'Volume 2.cbz');
  const scan = await scanMangaFolder(root);
  expect(scan.chapters).toHaveLength(0);
  expect(
    scan.notices.filter((notice) => notice.kind === 'skipped-chapter'),
  ).toHaveLength(2);
});

it.each([
  ['1.jpg', Buffer.from('not an image'), 'expected JPEG, PNG or WebP'],
  ['1.png', Buffer.alloc(0), '1 byte to 15 MiB'],
  ['../1.png', pagePng, 'invalid relative path'],
  ['/1.png', pagePng, 'absolute path'],
])(
  'rejects invalid CBZ contents %s with the archive path',
  async (name, data, message) => {
    const path = await archive([{ name, data }]);
    try {
      await scanMangaFolder(root);
      throw new Error('Expected scan to fail');
    } catch (error) {
      expect((error as Error).message).toContain(path);
      expect((error as Error).message).toContain(message);
    }
  },
);

it('detects mislabeled CBZ pages and preserves their content during extraction', async () => {
  const webp = Buffer.from('RIFF0000WEBP');
  await archive([
    { name: '08.jpg', data: pagePng },
    { name: '09.JPG', data: webp },
  ]);
  const chapter = (await scanMangaFolder(root)).chapters[0];
  expect(chapter.images.map((image) => image.contentType)).toEqual([
    'image/png',
    'image/webp',
  ]);
  await withChapterImages(
    chapter,
    DEFAULT_MAX_REQUEST_BYTES,
    undefined,
    async (prepared) => {
      expect(prepared.images.map((image) => image.contentType)).toEqual([
        'image/png',
        'image/webp',
      ]);
      expect(await readFile(prepared.images[0].path)).toEqual(pagePng);
      expect(await readFile(prepared.images[1].path)).toEqual(webp);
    },
  );
});

it('rejects encrypted archives, duplicate entries and damaged CRC', async () => {
  const path = join(root, 'Chapter 1.cbz');
  await writeFile(
    path,
    makeCbz([{ name: '1.png', data: pagePng, encrypted: true }]),
  );
  await expect(scanMangaFolder(root)).rejects.toThrow('password-protected');
  await archive([
    { name: '1.png', data: pagePng },
    { name: '1.png', data: pagePng },
  ]);
  await expect(scanMangaFolder(root)).rejects.toThrow('duplicate CBZ entry');
  const broken = makeCbz([{ name: '1.png', data: pagePng }]);
  const central = broken.indexOf(Buffer.from('504b0102', 'hex'));
  broken.writeUInt32LE(0, central + 16);
  await writeFile(path, broken);
  await expect(scanMangaFolder(root)).rejects.toThrow('CRC mismatch');
});

it('rejects non-ZIP and oversized archives without attempting extraction', async () => {
  const path = join(root, '1.cbz');
  await writeFile(path, 'bad zip');
  await expect(scanMangaFolder(root)).rejects.toThrow(path);
  await truncate(path, 100 * 1024 * 1024 + 1);
  await expect(scanMangaFolder(root)).rejects.toThrow(
    'CBZ must contain 1 byte to 100 MiB',
  );
});

it('enforces image count, extracted size and request size limits before upload', async () => {
  const path = await archive(
    Array.from({ length: 101 }, (_, n) => ({
      name: `${n}.png`,
      data: pagePng,
    })),
  );
  await expect(scanMangaFolder(root)).rejects.toThrow('API limit 100');
  await archive();
  await expect(scanMangaFolder(root, 1024)).rejects.toThrow(
    'request upper bound',
  );
  // Advertised size is validated before decompression (including ZIP bombs).
  const oversized = makeCbz([{ name: '1.png', data: pagePng }]);
  const central = oversized.indexOf(Buffer.from('504b0102', 'hex'));
  oversized.writeUInt32LE(15 * 1024 * 1024 + 1, central + 24);
  await writeFile(path, oversized);
  await expect(scanMangaFolder(root)).rejects.toThrow('1 byte to 15 MiB');
});

it.each([false, true])(
  'streams a chapter to private temp files and cleans them after work (failure=%s)',
  async (fail) => {
    const path = await archive([
      { name: 'nested/10.png', data: pagePng },
      { name: 'nested/2.png', data: pagePng },
    ]);
    const chapter = (await scanMangaFolder(root)).chapters[0];
    const original = await readFile(path);
    let temporary = '';
    const work = withChapterImages(
      chapter,
      DEFAULT_MAX_REQUEST_BYTES,
      undefined,
      async (prepared) => {
        expect(prepared.path).toBe(path);
        expect(prepared.images.map((image) => image.name)).toEqual([
          '2.png',
          '10.png',
        ]);
        temporary = dirname(prepared.images[0].path);
        expect((await lstat(temporary)).mode & 0o777).toBe(0o700);
        for (const image of prepared.images)
          expect(await readFile(image.path)).toEqual(pagePng);
        if (fail) throw new Error('simulated upload failure');
        return 42;
      },
    );
    if (fail) await expect(work).rejects.toThrow('simulated upload failure');
    else expect(await work).toBe(42);
    await expect(lstat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(path)).toEqual(original);
  },
);

it('does not process changed or cancelled CBZ sources', async () => {
  const path = await archive();
  const chapter = (await scanMangaFolder(root)).chapters[0];
  const work = vi.fn();
  await writeFile(path, 'replaced');
  await expect(
    withChapterImages(chapter, DEFAULT_MAX_REQUEST_BYTES, undefined, work),
  ).rejects.toThrow('changed since preflight');
  await expect(
    withChapterImages(
      chapter,
      DEFAULT_MAX_REQUEST_BYTES,
      AbortSignal.abort(),
      work,
    ),
  ).rejects.toThrow();
  expect(work).not.toHaveBeenCalled();
});
