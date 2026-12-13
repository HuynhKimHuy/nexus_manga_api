import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Logger, type INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';
import { testAuthorization } from './helpers/test-authorization.js';
import { Mangas } from '../src/modules/mangas/entities/mangas.entity.js';
import { Chapters } from '../src/modules/chapters/entities/chapters.entity.js';
import { User, UserRole } from '../src/modules/users/entities/user.entity.js';
import { R2StorageService } from '../src/modules/storage/r2-storage-service.js';
import { ChapterRepo } from '../src/modules/chapters/repositories/chapters.repo.js';
import { MangaImportService } from '../scripts/manga-import/import.service.js';
import { scanMangaFolder } from '../scripts/manga-import/folder-scanner.js';
import type { ImportOptions } from '../scripts/manga-import/manga-import.types.js';
import { makeCbz } from './fixtures/cbz.js';

describe.skipIf(!postgresTestsEnabled)(
  'Bulk import through real HTTP and PostgreSQL (no live R2)',
  () => {
    let app: INestApplication<App>;
    let db: DataSource;
    let admin: User;
    let options: ImportOptions;
    let root: string;
    const ids: string[] = [];
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    beforeAll(async () => {
      app = await createPostgresTestApp();
      await app.listen(0, '127.0.0.1');
      db = app.get(DataSource);
      const users = db.getRepository(User);
      admin = await users.save(
        users.create({
          email: `qa-bulk-${randomUUID()}@example.com`,
          role: UserRole.ADMIN,
        }),
      );
      const token = (await testAuthorization(app, admin.id)).replace(
        /^Bearer /,
        '',
      );
      options = {
        apiUrl: `${await app.getUrl()}/api/v1`,
        mangaId: '',
        token,
        concurrency: 2,
        timeoutMs: 10000,
        retries: 0,
        maxRequestBytes: 50 * 1024 * 1024,
      };
    });
    beforeEach(async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const storage = app.get(R2StorageService);
      vi.spyOn(storage, 'uploadObject').mockImplementation(async (key) =>
        storage.getPublicUrl(key),
      );
      vi.spyOn(storage, 'deleteObject').mockResolvedValue(undefined);
      const mangas = db.getRepository(Mangas);
      const manga = await mangas.save(
        mangas.create({
          title: 'Bulk target',
          slug: `qa-bulk-${randomUUID()}`,
        }),
      );
      ids.push(manga.id);
      options.mangaId = manga.id;
      root = await mkdtemp(join(tmpdir(), 'bulk-db-'));
      for (const name of ['Chapter 1', 'Chapter 2', 'Chapter 3.5']) {
        await mkdir(join(root, name));
        for (const file of ['2.png', '1.png'])
          await writeFile(join(root, name, file), png);
      }
    });
    afterEach(async () => {
      vi.restoreAllMocks();
      if (root) await rm(root, { recursive: true, force: true });
    });
    afterAll(async () => {
      try {
        if (db && ids.length)
          await db.transaction(async (manager) => {
            await manager.query(
              'DELETE FROM tbl_chapter_pages WHERE chapter_id IN (SELECT id FROM tbl_chapters WHERE manga_id = ANY($1::uuid[]))',
              [ids],
            );
            await manager.query(
              'DELETE FROM tbl_chapters WHERE manga_id = ANY($1::uuid[])',
              [ids],
            );
            await manager.query(
              'DELETE FROM tbl_mangas WHERE id = ANY($1::uuid[])',
              [ids],
            );
          });
        if (admin) await db.getRepository(User).delete(admin.id);
      } finally {
        await app?.close();
      }
    });

    it('imports into an existing manga using multipart API and reruns without duplicate writes', async () => {
      const scan = await scanMangaFolder(root);
      const service = new MangaImportService(options);
      expect(
        (await service.importManga(scan, () => {})).every(
          (r) => r.status === 'imported',
        ),
      ).toBe(true);
      const chapters = await db.getRepository(Chapters).find({
        where: { mangaId: options.mangaId },
        order: { number: 'ASC' },
      });
      expect(chapters.map((c) => c.number)).toEqual(['1.00', '2.00', '3.50']);
      expect(chapters.every((c) => c.status === 'published')).toBe(true);
      const rerun = await service.importManga(scan, () => {});
      expect(rerun.every((r) => r.status === 'skipped')).toBe(true);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(3);
      const pages = await db.query(
        'SELECT p.* FROM tbl_chapter_pages p JOIN tbl_chapters c ON c.id = p.chapter_id WHERE c.manga_id = $1',
        [options.mangaId],
      );
      expect(pages).toHaveLength(6);
      expect(
        pages.every(
          (p: { upload_status: string }) => p.upload_status === 'ready',
        ),
      ).toBe(true);
    });
    it('runs the actual CLI with a nested CBZ and reads its naturally ordered pages through the API', async () => {
      await rm(join(root, 'Chapter 2'), { recursive: true });
      const first = Buffer.concat([png, Buffer.from('first')]);
      const second = Buffer.concat([png, Buffer.from('second')]);
      await writeFile(
        join(root, 'Chapter 2.cbz'),
        makeCbz([
          { name: 'images/10.png', data: second },
          { name: 'images/2.png', data: first },
          { name: 'ComicInfo.xml', data: Buffer.from('<xml/>') },
        ]),
      );
      const run = promisify(execFile);
      const result = await run(
        process.execPath,
        [
          '--loader',
          'ts-node/esm',
          'scripts/manga-import/index.ts',
          '--api-url',
          options.apiUrl,
          '--manga-id',
          options.mangaId,
          '--path',
          root,
          '--report',
          join(root, 'cli-report.json'),
        ],
        { env: { ...process.env, MANGA_IMPORT_TOKEN: options.token } },
      );
      expect(result.stdout).toContain('Completed: 3');
      const list = await fetch(
        `${options.apiUrl}/mangas/${options.mangaId}/chapters`,
      );
      const body = await list.json();
      expect(body.data.map((c: { number: string }) => c.number).sort()).toEqual(
        ['1.00', '2.00', '3.50'],
      );
      const chapter = body.data.find(
        (c: { number: string }) => c.number === '2.00',
      );
      const pages = await fetch(
        `${options.apiUrl}/mangas/${options.mangaId}/chapters/${chapter.id}/pages`,
      );
      expect(
        (await pages.json()).data.map(
          (p: { pageNumber: number; sizeBytes: number }) => [
            p.pageNumber,
            p.sizeBytes,
          ],
        ),
      ).toEqual([
        [1, first.length],
        [2, second.length],
      ]);
      const resumed = await new MangaImportService(options).importManga(
        await scanMangaFolder(root),
        () => {},
      );
      expect(resumed.every((chapter) => chapter.status === 'skipped')).toBe(
        true,
      );
      const uploadedBuffers = vi
        .mocked(app.get(R2StorageService))
        .uploadObject.mock.calls.map((call) => call[1]);
      expect(uploadedBuffers).toContainEqual(first);
      expect(uploadedBuffers).toContainEqual(second);
    }, 20000);

    it('rolls back a failing chapter while preserving other chapters, then resumes only the missing one', async () => {
      const repository = app.get(ChapterRepo);
      const original = repository.createWithPages.bind(repository);
      const save = vi
        .spyOn(repository, 'createWithPages')
        .mockImplementation((dto, id, pages) =>
          original(
            dto,
            id,
            dto.number === '2'
              ? pages.map((p, i) => (i === 1 ? { ...p, sizeBytes: 0 } : p))
              : pages,
          ),
        );
      const scan = await scanMangaFolder(root);
      const results = await new MangaImportService({
        ...options,
        concurrency: 1,
      }).importManga(scan, () => {});
      expect(results.map((r) => r.status)).toEqual([
        'imported',
        'uncertain',
        'skipped',
      ]);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(1);
      const failedId = save.mock.calls.find(
        (call) => call[0].number === '2',
      )![1];
      expect(
        await db.query(
          'SELECT id FROM tbl_chapter_pages WHERE chapter_id = $1',
          [failedId],
        ),
      ).toHaveLength(0);
      save.mockRestore();
      const resumed = await new MangaImportService(options).importManga(
        scan,
        () => {},
      );
      expect(resumed.map((r) => r.status)).toEqual([
        'skipped',
        'imported',
        'imported',
      ]);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(3);
    });
    it('reconciles a lost successful response without repeating chapter creation', async () => {
      let posts = 0;
      const lostResponse: typeof fetch = async (input, init) => {
        const response = await fetch(input, init);
        if (init?.method === 'POST') {
          await response.arrayBuffer();
          posts++;
          throw new Error('Simulated lost response after commit');
        }
        return response;
      };
      const results = await new MangaImportService(options, {
        fetch: lostResponse,
      }).importManga(await scanMangaFolder(root), () => {});
      expect(
        results.every(
          (r) => r.status === 'imported' && r.message?.includes('Recovered'),
        ),
      ).toBe(true);
      expect(posts).toBe(3);
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(3);
    });
    it('rejects an invalid token without uploading images or creating chapters', async () => {
      const upload = vi.spyOn(app.get(R2StorageService), 'uploadObject');
      const results = await new MangaImportService({
        ...options,
        token: 'invalid-token',
        concurrency: 1,
      }).importManga(await scanMangaFolder(root), () => {});
      expect(results.map((r) => r.status)).toEqual([
        'failed',
        'skipped',
        'skipped',
      ]);
      expect(upload).not.toHaveBeenCalled();
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(0);
    });
    it('dry-run makes no HTTP or DB changes', async () => {
      const client = vi.fn<typeof fetch>();
      const results = await new MangaImportService(
        { ...options, dryRun: true, token: '' },
        { fetch: client },
      ).importManga(await scanMangaFolder(root), () => {});
      expect(results.every((r) => r.status === 'dry-run')).toBe(true);
      expect(client).not.toHaveBeenCalled();
      expect(
        await db.getRepository(Chapters).countBy({ mangaId: options.mangaId }),
      ).toBe(0);
    });
  },
);
