import { Logger } from '@nestjs/common';
import {
  traceUploadStage,
  UPLOAD_PROGRESS_INTERVAL_MS,
} from './upload-stage.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('reports a pending stage and stops heartbeats after completion', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  let finish!: (value: string) => void;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const result = traceUploadStage(
    'chapterId=chapter',
    'r2-upload',
    () => pending,
    () => 'completed=3/10 activePages=4,5',
  );
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining(
      'upload.stage.start chapterId=chapter stage=r2-upload',
    ),
  );
  await vi.advanceTimersByTimeAsync(UPLOAD_PROGRESS_INTERVAL_MS);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining('completed=3/10 activePages=4,5'),
  );
  finish('done');
  expect(await result).toBe('done');
  expect(log).toHaveBeenLastCalledWith(
    expect.stringContaining('upload.stage.done'),
  );
  await vi.advanceTimersByTimeAsync(UPLOAD_PROGRESS_INTERVAL_MS * 2);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('preserves failures without logging exception secrets or leaking a timer', async () => {
  vi.useFakeTimers();
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  const errorLog = vi
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => {});
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const failure = new Error('secret-storage-url');
  await expect(
    traceUploadStage('chapterId=chapter', 'db-save-pages', () =>
      Promise.reject(failure),
    ),
  ).rejects.toBe(failure);
  expect(errorLog).toHaveBeenCalledWith(
    expect.stringContaining(
      'upload.stage.failed chapterId=chapter stage=db-save-pages',
    ),
  );
  expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
    'secret-storage-url',
  );
  await vi.advanceTimersByTimeAsync(UPLOAD_PROGRESS_INTERVAL_MS * 2);
  expect(warn).not.toHaveBeenCalled();
});
