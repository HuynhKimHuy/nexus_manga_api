import { openAsBlob } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { z } from 'zod';
import { parseChapterNumber } from './folder-scanner.js';
import { withChapterImages } from './cbz-reader.js';
import { backoff, delay, runUploadQueue } from './upload-queue.js';
import type {
  ChapterResult,
  FolderScan,
  ImportChapter,
  ImportOptions,
  Progress,
} from './manga-import.types.js';

const chapterSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  status: z.enum(['draft', 'published']),
});
type ApiChapter = z.infer<typeof chapterSchema>;
const listSchema = z.object({
  data: z.array(chapterSchema),
  meta: z.object({ totalPages: z.number().int().min(0).max(1_000_000) }),
});
const pagesSchema = z.object({
  data: z.array(
    z.object({
      pageNumber: z.number().int().positive(),
      sizeBytes: z.number().nonnegative(),
      contentType: z.string(),
    }),
  ),
});

export class ApiFailure extends Error {
  constructor(
    public readonly status: number | undefined,
    message: string,
  ) {
    super(message);
  }
  get transient() {
    return (
      this.status === undefined ||
      this.status === 408 ||
      this.status === 429 ||
      this.status >= 500
    );
  }
  get ambiguous() {
    return (
      this.status === undefined ||
      this.status === 408 ||
      (this.status >= 200 && this.status < 300) ||
      this.status >= 500
    );
  }
}

export function normalizeApiUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      'API URL must be an HTTP(S) origin or URL ending in /api/v1',
    );
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'API URL must use HTTP(S), without credentials, query or fragment',
    );
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path || '/api/v1';
  if (!url.pathname.endsWith('/api/v1'))
    throw new Error('API URL must end in /api/v1');
  return url.href.replace(/\/+$/, '');
}

export interface ImportRuntime {
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export class MangaImportService {
  private readonly fetch: typeof globalThis.fetch;
  private readonly sleep: NonNullable<ImportRuntime['sleep']>;
  private readonly base: string;
  private halted?: string;

  constructor(
    private readonly options: ImportOptions,
    runtime: ImportRuntime = {},
  ) {
    this.fetch = runtime.fetch ?? globalThis.fetch;
    this.sleep = runtime.sleep ?? delay;
    this.base = normalizeApiUrl(options.apiUrl);
  }

  private async request(
    endpoint: string,
    init: RequestInit = {},
  ): Promise<unknown> {
    const signals = [AbortSignal.timeout(this.options.timeoutMs)];
    if (this.options.signal) signals.push(this.options.signal);
    let response: Response;
    try {
      response = await this.fetch(`${this.base}${endpoint}`, {
        ...init,
        redirect: 'error',
        headers: { Authorization: `Bearer ${this.options.token}` },
        signal: AbortSignal.any(signals),
      });
    } catch {
      throw new ApiFailure(
        undefined,
        'API connection failed or request timed out; outcome may be unknown',
      );
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ApiFailure(
        response.status,
        `HTTP ${response.status}: API returned an invalid JSON response`,
      );
    }
    if (!response.ok) {
      const code = z
        .object({
          error: z.object({
            code: z
              .string()
              .regex(/^[A-Z_]+$/)
              .max(100),
          }),
        })
        .safeParse(body);
      // Never log arbitrary server messages, headers, tokens, or fetch error causes.
      throw new ApiFailure(
        response.status,
        `HTTP ${response.status}${code.success ? ` (${code.data.error.code})` : ''}`,
      );
    }
    return body;
  }

  private async get(endpoint: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request(endpoint);
      } catch (error) {
        if (
          !(error instanceof ApiFailure) ||
          !error.transient ||
          attempt >= this.options.retries ||
          this.options.signal?.aborted
        )
          throw error;
        await this.sleep(backoff(attempt), this.options.signal);
      }
    }
  }

  private chapterPath() {
    return `/mangas/${this.options.mangaId}/chapters`;
  }

  private async existingChapters(): Promise<Map<string, ApiChapter>> {
    const found = new Map<string, ApiChapter>();
    for (let page = 1; ; page++) {
      const parsed = listSchema.safeParse(
        await this.get(`${this.chapterPath()}?page=${page}&limit=50`),
      );
      if (!parsed.success)
        throw new Error('API returned an invalid chapter list');
      for (const chapter of parsed.data.data) {
        const number = parseChapterNumber(chapter.number);
        if (number === null || found.has(number))
          throw new Error('API returned invalid or duplicate chapter numbers');
        found.set(number, chapter);
      }
      if (page >= parsed.data.meta.totalPages || !parsed.data.data.length)
        return found;
    }
  }

  private async multipart(chapter: ImportChapter): Promise<FormData> {
    if (chapter.requestBytesUpperBound > this.options.maxRequestBytes)
      throw new Error(`${chapter.path}: request exceeds configured limit`);
    const form = new FormData();
    form.set('number', chapter.number);
    form.set('title', chapter.title);
    for (const [index, image] of chapter.images.entries()) {
      const info = await lstat(image.path);
      if (
        !info.isFile() ||
        info.size !== image.sizeBytes ||
        info.mtimeMs !== image.modifiedMs
      )
        throw new Error(
          `${image.path}: file changed since preflight; scan again`,
        );
      // File-backed Blobs stream through native fetch/FormData, without readFile().
      // Generated names preserve the scanner's exact order through the API's sort.
      const extension =
        image.contentType === 'image/jpeg'
          ? 'jpg'
          : image.contentType === 'image/png'
            ? 'png'
            : 'webp';
      const blob = await openAsBlob(image.path, { type: image.contentType });
      form.append(
        'images',
        blob,
        `${String(index + 1).padStart(6, '0')}.${extension}`,
      );
    }
    return form;
  }

  private async reconcile(
    chapter: ImportChapter,
    attempts: number,
  ): Promise<ChapterResult> {
    // An absent row does NOT prove that the timed-out server request has finished.
    // Poll boundedly, then leave the outcome uncertain instead of resending a POST.
    for (let poll = 0; poll <= this.options.retries; poll++) {
      if (poll) await this.sleep(backoff(poll - 1), this.options.signal);
      const existing = (await this.existingChapters()).get(chapter.number);
      if (!existing) continue;
      const parsed = pagesSchema.safeParse(
        await this.get(`${this.chapterPath()}/${existing.id}/pages`),
      );
      const matches =
        existing.status === 'published' &&
        parsed.success &&
        parsed.data.data.length === chapter.images.length &&
        parsed.data.data.every(
          (page, index) =>
            page.pageNumber === index + 1 &&
            page.sizeBytes === chapter.images[index].sizeBytes &&
            page.contentType === chapter.images[index].contentType,
        );
      return {
        number: chapter.number,
        path: chapter.path,
        pages: chapter.images.length,
        attempts,
        chapterId: existing.id,
        status: matches ? 'imported' : 'failed',
        message: matches
          ? 'Recovered via API: published chapter and page metadata match (content is not hashed)'
          : 'Chapter now exists but page metadata differs; retained without changes, inspect manually',
      };
    }
    return {
      number: chapter.number,
      path: chapter.path,
      pages: chapter.images.length,
      attempts,
      status: 'uncertain',
      message:
        'Request outcome unknown; no POST was repeated. Wait for the server to finish, then rerun to check existing chapters',
    };
  }

  private async upload(chapter: ImportChapter): Promise<ChapterResult> {
    let attempts = 0;
    const result = (
      status: ChapterResult['status'],
      message: string,
      chapterId?: string,
    ): ChapterResult => ({
      number: chapter.number,
      path: chapter.path,
      pages: chapter.images.length,
      attempts,
      status,
      message,
      chapterId,
    });
    for (let retry = 0; ; retry++) {
      try {
        const body = await this.multipart(chapter);
        attempts++;
        const response = z
          .object({ data: chapterSchema })
          .safeParse(
            await this.request(this.chapterPath(), { method: 'POST', body }),
          );
        if (
          !response.success ||
          parseChapterNumber(response.data.data.number) !== chapter.number ||
          response.data.data.status !== 'published'
        )
          throw new ApiFailure(
            201,
            'API response could not confirm the created chapter',
          );
        return result('imported', 'Chapter imported', response.data.data.id);
      } catch (error) {
        if (
          error instanceof ApiFailure &&
          (error.status === 401 || error.status === 403)
        )
          this.halted = `Authentication/authorization failed (HTTP ${error.status})`;
        if (
          error instanceof ApiFailure &&
          error.status === 429 &&
          retry < this.options.retries &&
          !this.options.signal?.aborted
        ) {
          await this.sleep(backoff(retry), this.options.signal);
          continue;
        }
        if (error instanceof ApiFailure && error.status === 409) {
          const existing = (await this.existingChapters()).get(chapter.number);
          return result(
            existing ? 'skipped' : 'failed',
            'Conflict: no chapter was overwritten',
            existing?.id,
          );
        }
        if (error instanceof ApiFailure && error.ambiguous) {
          try {
            return await this.reconcile(chapter, attempts);
          } catch {
            return result(
              'uncertain',
              'Request outcome unknown and reconciliation failed; no POST was repeated. Check the API before rerunning',
            );
          }
        }
        return result('failed', this.safeMessage(error));
      }
    }
  }

  private safeMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : 'Import failed';
    return this.options.token
      ? message.replaceAll(this.options.token, '[REDACTED]')
      : message;
  }

  async importManga(
    scan: FolderScan,
    progress: Progress = console.log,
  ): Promise<ChapterResult[]> {
    this.halted = undefined;
    if (this.options.dryRun)
      return scan.chapters.map((chapter) => ({
        number: chapter.number,
        path: chapter.path,
        pages: chapter.images.length,
        attempts: 0,
        status: 'dry-run',
      }));
    if (!this.options.token.trim() || /\s/.test(this.options.token))
      throw new Error('A nonempty ADMIN access token is required');
    if (!scan.chapters.length)
      throw new Error('No nonempty, valid chapters to import');
    const manga = z
      .object({ data: z.object({ id: z.uuid() }) })
      .safeParse(await this.get(`/mangas/${this.options.mangaId}`));
    if (
      !manga.success ||
      manga.data.data.id.toLowerCase() !== this.options.mangaId.toLowerCase()
    )
      throw new Error('API could not confirm the target manga');
    const existing = await this.existingChapters();
    let completed = 0;
    return runUploadQueue(
      scan.chapters,
      this.options.concurrency,
      async (chapter) => {
        let result: ChapterResult;
        const found = existing.get(chapter.number);
        if (found || this.halted || this.options.signal?.aborted) {
          result = {
            number: chapter.number,
            path: chapter.path,
            pages: chapter.images.length,
            attempts: 0,
            status: 'skipped',
            chapterId: found?.id,
            message: found
              ? 'Chapter already exists; left unchanged'
              : (this.halted ?? 'Import interrupted; not attempted'),
          };
        } else {
          progress(
            `[${completed}/${scan.chapters.length}] Chapter ${chapter.number} uploading`,
          );
          try {
            result = await withChapterImages(
              chapter,
              this.options.maxRequestBytes,
              this.options.signal,
              (prepared) => this.upload(prepared),
            );
          } catch (error) {
            result = {
              number: chapter.number,
              path: chapter.path,
              pages: chapter.images.length,
              attempts: 0,
              status: 'failed',
              message: this.safeMessage(error),
            };
          }
        }
        // A timed-out server can still be uploading. Do not schedule more chapters
        // while that outcome is unknown, or server-side concurrency could grow.
        if (result.status === 'uncertain')
          this.halted =
            'An earlier request has an unknown outcome; wait for the server to finish and rerun';
        progress(
          `[${++completed}/${scan.chapters.length}] [${result.status.toUpperCase()}] Chapter ${chapter.number}${result.message ? `: ${result.message}` : ''}`,
        );
        return result;
      },
    );
  }
}
