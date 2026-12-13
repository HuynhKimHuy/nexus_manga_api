export interface ImportImage {
  path: string;
  name: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  modifiedMs: number;
  archiveEntry?: string;
}

export interface ImportChapter {
  number: string;
  title: string;
  path: string;
  images: ImportImage[];
  sizeBytes: number;
  requestBytesUpperBound: number;
  archive?: { sizeBytes: number; modifiedMs: number };
}

export interface ScanNotice {
  kind: 'ignored-file' | 'skipped-chapter';
  path: string;
  message: string;
  number?: string;
}

export interface FolderScan {
  path: string;
  chapters: ImportChapter[];
  notices: ScanNotice[];
  totalPages: number;
  totalBytes: number;
}

export interface ImportOptions {
  apiUrl: string;
  mangaId: string;
  token: string;
  concurrency: number;
  timeoutMs: number;
  retries: number;
  maxRequestBytes: number;
  dryRun?: boolean;
  signal?: AbortSignal;
}

export interface ChapterResult {
  number?: string;
  path: string;
  status: 'imported' | 'skipped' | 'failed' | 'uncertain' | 'dry-run';
  pages: number;
  attempts: number;
  chapterId?: string;
  message?: string;
}

export interface ImportReport {
  version: 1;
  mangaId: string;
  path: string;
  dryRun: boolean;
  startedAt: string;
  finishedAt?: string;
  totalPages: number;
  totalBytes: number;
  notices: ScanNotice[];
  chapters: ChapterResult[];
  error?: string;
}

export type Progress = (message: string) => void;
