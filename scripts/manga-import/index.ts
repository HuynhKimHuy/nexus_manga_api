import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { scanMangaFolder } from './folder-scanner.js';
import { MangaImportService, normalizeApiUrl } from './import.service.js';
import {
  createReport,
  formatBytes,
  saveReport,
  summary,
} from './import-report.js';
import type { ImportReport } from './manga-import.types.js';

const usage = `Usage: npm run manga:import -- --manga-id <UUID> --path /path/to/manga [options]
  --api-url <URL>          Default: MANGA_IMPORT_API_URL or http://localhost:3000/api/v1
  --token-file <path>      Read ADMIN access token from file; otherwise MANGA_IMPORT_TOKEN
  --concurrency <1..8>     Chapters at once (default 2)
  --max-request-mib <n>    Per-request limit including multipart reserve (default 50, max 1000)
  --timeout-ms <n>         Per-request timeout (default 300000)
  --retries <0..5>         GET/HTTP 429 retries and uncertain-outcome polling (default 2)
  --report <path>          JSON report (must not already exist)
  --dry-run               Scan and report only; no token or network required
  --help                  Show this message`;

async function main() {
  let report: ImportReport | undefined;
  let reportPath: string | undefined;
  let reportCreated = false;
  let token = '';
  const abort = new AbortController();
  const interrupt = () => abort.abort();
  try {
    const { values } = parseArgs({
      options: {
        'manga-id': { type: 'string' },
        path: { type: 'string' },
        'api-url': { type: 'string' },
        'token-file': { type: 'string' },
        concurrency: { type: 'string' },
        'max-request-mib': { type: 'string' },
        'timeout-ms': { type: 'string' },
        retries: { type: 'string' },
        report: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean' },
      },
    });
    if (values.help) {
      console.log(usage);
      return;
    }
    const config = z
      .object({
        mangaId: z.uuid(),
        path: z.string().min(1),
        concurrency: z.coerce.number().int().min(1).max(8),
        maxRequestMiB: z.coerce.number().positive().max(1000),
        timeoutMs: z.coerce.number().int().min(1).max(3_600_000),
        retries: z.coerce.number().int().min(0).max(5),
      })
      .parse({
        mangaId: values['manga-id'],
        path: values.path,
        concurrency: values.concurrency ?? 2,
        maxRequestMiB: values['max-request-mib'] ?? 50,
        timeoutMs: values['timeout-ms'] ?? 300000,
        retries: values.retries ?? 2,
      });
    const apiUrl = normalizeApiUrl(
      values['api-url'] ??
        process.env.MANGA_IMPORT_API_URL ??
        'http://localhost:3000/api/v1',
    );
    const maxRequestBytes = Math.floor(config.maxRequestMiB * 1024 * 1024);
    if (!values['dry-run']) {
      token = (
        values['token-file']
          ? await readFile(values['token-file'], 'utf8')
          : (process.env.MANGA_IMPORT_TOKEN ?? '')
      ).trim();
      if (!token || /\s/.test(token))
        throw new Error(
          'Set MANGA_IMPORT_TOKEN or --token-file to a valid ADMIN access token',
        );
    }
    const scan = await scanMangaFolder(config.path, maxRequestBytes);
    console.log(
      `Manga Import${values['dry-run'] ? ' (dry-run)' : ''}\nChapters: ${scan.chapters.length}\nPages: ${scan.totalPages}\nTotal size: ${formatBytes(scan.totalBytes)}\nConcurrency: ${config.concurrency}`,
    );
    for (const notice of scan.notices)
      console.log(
        `[${notice.kind.toUpperCase()}] ${notice.path}: ${notice.message}`,
      );
    if (!scan.chapters.length)
      throw new Error('No nonempty, valid chapters found');
    reportPath = resolve(
      values.report ??
        `manga-import-report-${config.mangaId}-${Date.now()}.json`,
    );
    report = createReport(
      scan,
      config.mangaId.toLowerCase(),
      values['dry-run'] ?? false,
    );
    await saveReport(reportPath, report, true);
    reportCreated = true;
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    const service = new MangaImportService({
      ...config,
      mangaId: config.mangaId.toLowerCase(),
      apiUrl,
      token,
      maxRequestBytes,
      dryRun: values['dry-run'],
      signal: abort.signal,
    });
    report.chapters.push(...(await service.importManga(scan)));
    report.finishedAt = new Date().toISOString();
    await saveReport(reportPath, report);
    console.log(`${summary(report)}\nReport: ${reportPath}`);
    process.exitCode = abort.signal.aborted
      ? 130
      : report.chapters.some((chapter) =>
            ['failed', 'uncertain'].includes(chapter.status),
          )
        ? 1
        : 0;
  } catch (error) {
    let message =
      error instanceof Error ? error.message : 'Manga import failed';
    if (token) message = message.replaceAll(token, '[REDACTED]');
    console.error(message);
    if (reportCreated && report && reportPath) {
      report.error = message;
      report.finishedAt = new Date().toISOString();
      try {
        await saveReport(reportPath, report);
        console.error(`Report: ${reportPath}`);
      } catch {
        console.error('Could not save final report');
      }
    }
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
}

await main();
