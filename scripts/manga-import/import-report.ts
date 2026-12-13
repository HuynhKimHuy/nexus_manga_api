import { rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { FolderScan, ImportReport } from './manga-import.types.js';

export function formatBytes(bytes: number): string {
  for (const [unit, size] of [
    ['GiB', 1024 ** 3],
    ['MiB', 1024 ** 2],
    ['KiB', 1024],
  ] as const)
    if (bytes >= size) return `${(bytes / size).toFixed(2)} ${unit}`;
  return `${bytes} B`;
}

export function createReport(
  scan: FolderScan,
  mangaId: string,
  dryRun: boolean,
): ImportReport {
  return {
    version: 1,
    mangaId,
    path: scan.path,
    dryRun,
    startedAt: new Date().toISOString(),
    totalPages: scan.totalPages,
    totalBytes: scan.totalBytes,
    notices: scan.notices,
    chapters: scan.notices
      .filter((notice) => notice.kind === 'skipped-chapter')
      .map((notice) => ({
        path: notice.path,
        number: notice.number,
        status: 'skipped',
        pages: 0,
        attempts: 0,
        message: notice.message,
      })),
  };
}

export function summary(report: ImportReport): string {
  const count = (status: string) =>
    report.chapters.filter((chapter) => chapter.status === status).length;
  return `Completed: ${count('imported')}\nFailed: ${count('failed')}\nUncertain: ${count('uncertain')}\nSkipped: ${count('skipped')}\nDry-run: ${count('dry-run')}`;
}

export async function saveReport(
  path: string,
  report: ImportReport,
  initial = false,
) {
  const json = JSON.stringify(report, null, 2) + '\n';
  if (initial) {
    await writeFile(path, json, { flag: 'wx', mode: 0o600 });
    return;
  }
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, json, { flag: 'wx', mode: 0o600 });
  await rename(temporary, path);
}
