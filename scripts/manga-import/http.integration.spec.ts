import { createServer, type Server } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MangaImportService } from './import.service.js';
import { scanMangaFolder } from './folder-scanner.js';
import type { ImportOptions } from './manga-import.types.js';
import { makeCbz } from '../../test/fixtures/cbz.js';

const exec = promisify(execFile);
const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
let root: string;
let server: Server;
let options: ImportOptions;
let postDelay: number;
let posts: number;
let peak: number;
let active: number;
let received: { length: number; declaredLength: number; body: Buffer }[];
let existing: { id: string; number: string; status: string }[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bulk-http-'));
  for (const chapter of ['1', '2', '3']) {
    await mkdir(join(root, chapter));
    await writeFile(join(root, chapter, '10.png'), png);
    await writeFile(join(root, chapter, '2.png'), png);
  }
  posts = 0;
  peak = 0;
  active = 0;
  postDelay = 10;
  existing = [];
  received = [];
  options = {
    apiUrl: '',
    mangaId: randomUUID(),
    token: 'http-test-token',
    concurrency: 2,
    timeoutMs: 1000,
    retries: 0,
    maxRequestBytes: 50 * 1024 * 1024,
  };
  server = createServer((req, res) => {
    void (async () => {
      const reply = (value: unknown) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(value));
      };
      if (req.method === 'POST') {
        posts++;
        active++;
        peak = Math.max(peak, active);
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        received.push({
          length: body.length,
          declaredLength: Number(req.headers['content-length']),
          body,
        });
        const number =
          /name="number"\r\n\r\n([^\r]+)/.exec(body.toString())?.[1] ?? '';
        await new Promise((done) => setTimeout(done, postDelay));
        const chapter = { id: randomUUID(), number, status: 'published' };
        existing.push(chapter);
        active--;
        res.statusCode = 201;
        reply({ data: chapter });
      } else if (req.url?.includes('/pages')) {
        reply({
          data: [1, 2].map((pageNumber) => ({
            pageNumber,
            sizeBytes: png.length,
            contentType: 'image/png',
          })),
        });
      } else if (req.url?.includes('/chapters')) {
        reply({
          data: existing,
          meta: { totalPages: existing.length ? 1 : 0 },
        });
      } else reply({ data: { id: options.mangaId } });
    })().catch(() => {
      res.statusCode = 500;
      res.end('{}');
    });
  });
  await new Promise<void>((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('No test server address');
  options.apiUrl = `http://127.0.0.1:${address.port}/api/v1`;
});
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((done) => server?.close(() => done()));
  await rm(root, { recursive: true, force: true });
});

it('streams real multipart requests with bounded concurrency and correct Content-Length', async () => {
  const scan = await scanMangaFolder(root);
  const results = await new MangaImportService(options).importManga(
    scan,
    () => {},
  );
  expect(results.every((r) => r.status === 'imported')).toBe(true);
  expect(posts).toBe(3);
  expect(peak).toBe(2);
  for (const request of received) {
    expect(request.declaredLength).toBe(request.length);
    expect(request.length).toBeLessThan(
      scan.chapters[0].requestBytesUpperBound,
    );
    expect(request.body.toString()).toContain('filename="000001.png"');
    expect(request.body.toString()).toContain('filename="000002.png"');
  }
});

it('uploads a mixed folder/CBZ manga with mislabeled JPG pages using actual MIME types and skips existing chapters on rerun', async () => {
  await rm(join(root, '2'), { recursive: true });
  await writeFile(
    join(root, 'Chapter 2.cbz'),
    makeCbz([
      { name: 'nested/10.jpg', data: png },
      { name: 'nested/2.JPG', data: png },
    ]),
  );
  const scan = await scanMangaFolder(root);
  const service = new MangaImportService(options);
  const results = await service.importManga(scan, () => {});
  expect(results.map((r) => r.status)).toEqual([
    'imported',
    'imported',
    'imported',
  ]);
  expect(posts).toBe(3);
  expect(peak).toBe(2);
  for (const request of received) {
    expect(request.declaredLength).toBe(request.length);
    expect(request.body.toString()).toContain('filename="000001.png"');
    expect(request.body.toString()).toContain('filename="000002.png"');
    expect(request.body.toString()).toContain('Content-Type: image/png');
    expect(request.body.toString()).not.toContain('Content-Type: image/jpeg');
  }
  expect(
    (await service.importManga(scan, () => {})).every(
      (r) => r.status === 'skipped',
    ),
  ).toBe(true);
  expect(posts).toBe(3);
});

it('handles a real request timeout without repeating the POST and skips it on a later rerun', async () => {
  postDelay = 600;
  const scan = await scanMangaFolder(root);
  scan.chapters = scan.chapters.slice(0, 1);
  const results = await new MangaImportService({
    ...options,
    timeoutMs: 250,
  }).importManga(scan, () => {});
  expect(results[0].status).toBe('uncertain');
  expect(posts).toBe(1);
  await new Promise((done) => setTimeout(done, 650));
  const again = await new MangaImportService(options).importManga(
    scan,
    () => {},
  );
  expect(again[0].status).toBe('skipped');
  expect(posts).toBe(1);
});

it('runs the actual CLI dry-run without contacting even an available API and preserves existing report files', async () => {
  await rm(join(root, '2'), { recursive: true });
  await writeFile(
    join(root, 'Chapter 2.cbz'),
    makeCbz([
      { name: 'nested/10.png', data: png },
      { name: 'nested/2.png', data: png },
    ]),
  );
  const report = join(root, 'dry-run.json');
  const args = [
    '--loader',
    'ts-node/esm',
    'scripts/manga-import/index.ts',
    '--manga-id',
    options.mangaId,
    '--path',
    root,
    '--api-url',
    options.apiUrl,
    '--dry-run',
    '--report',
    report,
  ];
  const result = await exec(process.execPath, args, {
    cwd: resolve('.'),
    env: { ...process.env, MANGA_IMPORT_TOKEN: '' },
  });
  expect(result.stdout).toContain('Dry-run: 3');
  expect(posts).toBe(0);
  const saved = await readFile(report, 'utf8');
  expect(
    JSON.parse(saved).chapters.filter(
      (c: { status: string }) => c.status === 'dry-run',
    ),
  ).toHaveLength(3);
  await expect(
    exec(process.execPath, args, {
      cwd: resolve('.'),
      env: { ...process.env, MANGA_IMPORT_TOKEN: '' },
    }),
  ).rejects.toThrow();
  expect(await readFile(report, 'utf8')).toBe(saved);
}, 20000);
