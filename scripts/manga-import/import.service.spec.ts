import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { scanMangaFolder } from './folder-scanner.js';
import { MangaImportService, normalizeApiUrl } from './import.service.js';
import type { ImportOptions, FolderScan } from './manga-import.types.js';
import { createReport, summary } from './import-report.js';

const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
const requestUrl = (input: Parameters<typeof fetch>[0]) =>
  typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const error = (status: number) =>
  json(
    { error: { code: status === 401 ? 'UNAUTHORIZED' : 'BAD_REQUEST' } },
    status,
  );
let root: string;
let scan: FolderScan;
let options: ImportOptions;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bulk-import-unit-'));
  for (const n of ['1', '2', '3']) {
    await mkdir(join(root, n));
    await writeFile(join(root, n, '1.png'), png);
  }
  scan = await scanMangaFolder(root);
  options = {
    apiUrl: 'http://localhost:3000/api/v1',
    mangaId: randomUUID(),
    token: 'test-admin-token',
    concurrency: 2,
    timeoutMs: 1000,
    retries: 2,
    maxRequestBytes: 50 * 1024 * 1024,
  };
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function api(
  post: (number: string, init: RequestInit) => Promise<Response>,
  existing: { id: string; number: string; status: string }[] = [],
) {
  return vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
    const path = new URL(requestUrl(url)).pathname;
    if (init?.method === 'POST') {
      const number = (init.body as FormData).get('number');
      if (typeof number !== 'string') throw new Error('Missing chapter number');
      return post(number, init);
    }
    if (path.endsWith('/chapters'))
      return json({
        data: existing,
        meta: { totalPages: existing.length ? 1 : 0 },
      });
    if (path.endsWith('/pages'))
      return json({
        data: [{ pageNumber: 1, sizeBytes: 12, contentType: 'image/png' }],
      });
    return json({ data: { id: options.mangaId } });
  });
}

describe('bulk API import service', () => {
  it('stops scheduling after an uncertain outcome so timed-out server work cannot accumulate', async () => {
    const post = vi.fn().mockRejectedValue(new Error('connection reset'));
    const results = await new MangaImportService(
      { ...options, concurrency: 1 },
      { fetch: api(post), sleep: async () => {} },
    ).importManga(scan, () => {});
    expect(results.map((r) => r.status)).toEqual([
      'uncertain',
      'skipped',
      'skipped',
    ]);
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('retries a temporary GET failure before attempting any uploads', async () => {
    const post = vi
      .fn()
      .mockImplementation(async (number: string) =>
        json({ data: { id: randomUUID(), number, status: 'published' } }, 201),
      );
    const client = api(post);
    client.mockResolvedValueOnce(error(503));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const results = await new MangaImportService(options, {
      fetch: client,
      sleep,
    }).importManga(scan, () => {});
    expect(results.every((r) => r.status === 'imported')).toBe(true);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(500, undefined);
    expect(post).toHaveBeenCalledTimes(3);
  });
  it('does not retry an oversized HTTP 413 rejection', async () => {
    const post = vi.fn().mockResolvedValue(error(413));
    const results = await new MangaImportService(options, {
      fetch: api(post),
    }).importManga({ ...scan, chapters: scan.chapters.slice(0, 1) }, () => {});
    expect(results[0].status).toBe('failed');
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('does not call the API when no access token is supplied', async () => {
    const client = vi.fn<typeof fetch>();
    await expect(
      new MangaImportService(
        { ...options, token: '' },
        { fetch: client },
      ).importManga(scan, () => {}),
    ).rejects.toThrow('access token');
    expect(client).not.toHaveBeenCalled();
  });
  it('refuses to mark an uncertain chapter successful when its page metadata differs', async () => {
    const existing: { id: string; number: string; status: string }[] = [];
    const post = vi.fn().mockImplementation(async (number: string) => {
      existing.push({ id: randomUUID(), number, status: 'draft' });
      throw new Error('Lost response');
    });
    const results = await new MangaImportService(options, {
      fetch: api(post, existing),
    }).importManga(scan, () => {});
    expect(
      results.every(
        (r) => r.status === 'failed' && r.message?.includes('differs'),
      ),
    ).toBe(true);
    expect(post).toHaveBeenCalledTimes(3);
  });
  it('sends one multipart request per chapter and keeps a partial failure independent', async () => {
    const posted: string[] = [];
    const client = api(async (number, init) => {
      posted.push(number);
      expect((init.headers as Record<string, string>).Authorization).toBe(
        `Bearer ${options.token}`,
      );
      expect(init.redirect).toBe('error');
      const form = init.body as FormData;
      const files = form.getAll('images') as File[];
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe('000001.png');
      expect(Buffer.from(await files[0].arrayBuffer())).toEqual(png);
      return number === '2'
        ? error(400)
        : json(
            { data: { id: randomUUID(), number, status: 'published' } },
            201,
          );
    });
    const service = new MangaImportService(options, { fetch: client });
    const results = await service.importManga(scan, () => {});
    expect(posted.sort()).toEqual(['1', '2', '3']);
    expect(results.map((r) => r.status)).toEqual([
      'imported',
      'failed',
      'imported',
    ]);
    expect(
      client.mock.calls.every(
        ([, init]) => !['DELETE', 'PATCH'].includes(init?.method ?? 'GET'),
      ),
    ).toBe(true);
  });
  it('skips every existing chapter without overwriting, including drafts', async () => {
    const post = vi.fn().mockResolvedValue(error(400));
    const client = api(
      post,
      scan.chapters.map((c) => ({
        id: randomUUID(),
        number: `${c.number}.00`,
        status: 'draft',
      })),
    );
    const results = await new MangaImportService(options, {
      fetch: client,
    }).importManga(scan, () => {});
    expect(results.every((r) => r.status === 'skipped')).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });
  it.each([401, 403])(
    'stops scheduling after auth failure HTTP %s and never retries',
    async (status) => {
      const post = vi.fn().mockResolvedValue(error(status));
      const results = await new MangaImportService(
        { ...options, concurrency: 1 },
        { fetch: api(post) },
      ).importManga(scan, () => {});
      expect(post).toHaveBeenCalledTimes(1);
      expect(results.map((r) => r.status)).toEqual([
        'failed',
        'skipped',
        'skipped',
      ]);
      expect(JSON.stringify(results)).not.toContain(options.token);
    },
  );
  it('retries explicit rate-limit rejection with exponential backoff and fresh multipart bodies', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce(error(429))
      .mockResolvedValueOnce(error(429))
      .mockImplementation(async (number: string) =>
        json({ data: { id: randomUUID(), number, status: 'published' } }, 201),
      );
    const sleep = vi.fn().mockResolvedValue(undefined);
    const results = await new MangaImportService(
      { ...options, concurrency: 1 },
      { fetch: api(post), sleep },
    ).importManga(scan, () => {});
    expect(results[0].attempts).toBe(3);
    expect(results[0].status).toBe('imported');
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([500, 1000]);
    expect(post.mock.calls[0][1].body).not.toBe(post.mock.calls[1][1].body);
  });
  it('caps retries for HTTP 429', async () => {
    const post = vi.fn().mockResolvedValue(error(429));
    const results = await new MangaImportService(
      { ...options, concurrency: 1 },
      { fetch: api(post), sleep: async () => {} },
    ).importManga({ ...scan, chapters: scan.chapters.slice(0, 1) }, () => {});
    expect(post).toHaveBeenCalledTimes(3);
    expect(results[0].status).toBe('failed');
  });
  it('recovers a commit after a connection failure by reading chapter/page metadata', async () => {
    const existing: { id: string; number: string; status: string }[] = [];
    const post = vi.fn().mockImplementation(async (number: string) => {
      existing.push({ id: randomUUID(), number, status: 'published' });
      throw new Error(`network failure ${options.token}`);
    });
    const results = await new MangaImportService(options, {
      fetch: api(post, existing),
      sleep: async () => {},
    }).importManga(scan, () => {});
    expect(results.every((r) => r.status === 'imported')).toBe(true);
    expect(post).toHaveBeenCalledTimes(3);
    expect(results.every((r) => r.message?.includes('Recovered via API'))).toBe(
      true,
    );
    expect(JSON.stringify(results)).not.toContain(options.token);
  });
  it('does not repeat an uncertain POST when the chapter is still absent', async () => {
    const post = vi.fn().mockRejectedValue(new Error('connection reset'));
    const results = await new MangaImportService(options, {
      fetch: api(post),
      sleep: async () => {},
    }).importManga({ ...scan, chapters: scan.chapters.slice(0, 1) }, () => {});
    expect(post).toHaveBeenCalledTimes(1);
    expect(results[0].status).toBe('uncertain');
  });
  it('does not retry a conflict and leaves the concurrent chapter unchanged', async () => {
    const existing: { id: string; number: string; status: string }[] = [];
    const post = vi.fn().mockImplementation(async (number: string) => {
      existing.push({ id: randomUUID(), number, status: 'published' });
      return error(409);
    });
    const results = await new MangaImportService(options, {
      fetch: api(post, existing),
    }).importManga(scan, () => {});
    expect(results.every((r) => r.status === 'skipped')).toBe(true);
    expect(post).toHaveBeenCalledTimes(3);
  });
  it('dry-run makes no network requests and needs no credentials', async () => {
    const client = vi.fn<typeof fetch>();
    const results = await new MangaImportService(
      { ...options, dryRun: true, token: '' },
      { fetch: client },
    ).importManga(scan);
    expect(results.every((r) => r.status === 'dry-run')).toBe(true);
    expect(client).not.toHaveBeenCalled();
    const report = createReport(scan, options.mangaId, true);
    report.chapters.push(...results);
    expect(summary(report)).toContain('Dry-run: 3');
    expect(JSON.stringify(report)).not.toContain(options.token);
  });
  it('refuses files changed after scanning before sending their POST', async () => {
    await writeFile(scan.chapters[0].images[0].path, 'changed');
    const post = vi.fn().mockResolvedValue(error(400));
    const results = await new MangaImportService(options, {
      fetch: api(post),
    }).importManga({ ...scan, chapters: scan.chapters.slice(0, 1) }, () => {});
    expect(results[0].message).toContain('file changed');
    expect(post).not.toHaveBeenCalled();
  });
  it('checks all pages of the existing chapter list', async () => {
    const client = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const u = new URL(requestUrl(url));
      if (!u.pathname.endsWith('/chapters'))
        return json({ data: { id: options.mangaId } });
      const page = Number(u.searchParams.get('page'));
      return json({
        data: [{ id: randomUUID(), number: String(page), status: 'published' }],
        meta: { totalPages: 3 },
      });
    });
    const results = await new MangaImportService(options, {
      fetch: client,
    }).importManga(scan, () => {});
    expect(results.every((r) => r.status === 'skipped')).toBe(true);
    expect(client).toHaveBeenCalledTimes(4);
  });
});

describe('API URL', () => {
  it('accepts an origin or the existing API base path', () => {
    expect(normalizeApiUrl('http://localhost:3000')).toBe(
      'http://localhost:3000/api/v1',
    );
    expect(normalizeApiUrl('https://example.com/api/v1/')).toBe(
      'https://example.com/api/v1',
    );
  });
  it.each([
    'https://user:secret@example.com/api/v1',
    'https://example.com/api/v1?token=secret',
    'file:///api/v1',
    'not a url',
  ])('rejects unsafe URL %s', (value) => {
    expect(() => normalizeApiUrl(value)).toThrow();
  });
});
