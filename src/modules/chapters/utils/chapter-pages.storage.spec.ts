import { Logger } from '@nestjs/common';
import { preparePages } from './chapter-pages.upload.js';
import {
  PAGE_UPLOAD_CONCURRENCY,
  uploadPreparedPages,
} from './chapter-pages.storage.js';

afterEach(() => vi.restoreAllMocks());

function deferred() {
  let resolve!: (value: string) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<string>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function pages(count: number) {
  return preparePages(
    'chapter',
    1,
    Array.from({ length: count }, (_, index) => ({
      originalname: `${index + 1}.jpg`,
      mimetype: 'image/jpeg',
      buffer: Buffer.from([255, 216, 255, index]),
    })),
  );
}

it('bounds concurrent PUTs and preserves reading order when uploads finish out of order', async () => {
  const prepared = pages(10);
  const pending = prepared.map(() => deferred());
  let active = 0;
  let peak = 0;
  const storage = {
    uploadObject: vi.fn(async (_key: string, body: Buffer) => {
      active++;
      peak = Math.max(peak, active);
      try {
        return await pending[body[3]].promise;
      } finally {
        active--;
      }
    }),
  };
  const attempted: string[] = [];
  const result = uploadPreparedPages(prepared, storage, attempted);
  expect(storage.uploadObject).toHaveBeenCalledTimes(PAGE_UPLOAD_CONCURRENCY);
  // Finish each wave in reverse order, then let workers take the next pages.
  for (
    let start = 0;
    start < prepared.length;
    start += PAGE_UPLOAD_CONCURRENCY
  ) {
    for (
      let index =
        Math.min(start + PAGE_UPLOAD_CONCURRENCY, prepared.length) - 1;
      index >= start;
      index--
    ) {
      pending[index].resolve(`url-${index + 1}`);
    }
    await vi.waitFor(() =>
      expect(storage.uploadObject).toHaveBeenCalledTimes(
        Math.min(start + PAGE_UPLOAD_CONCURRENCY * 2, prepared.length),
      ),
    );
  }
  const uploaded = await result;
  expect(peak).toBe(PAGE_UPLOAD_CONCURRENCY);
  expect(uploaded.map((page) => page.pageNumber)).toEqual(
    prepared.map((page) => page.pageNumber),
  );
  expect(uploaded.map((page) => page.url)).toEqual(
    prepared.map((_, index) => `url-${index + 1}`),
  );
  expect(attempted).toEqual(prepared.map((page) => page.objectKey));
});

it('stops scheduling on failure and waits for all active PUTs before allowing cleanup', async () => {
  const prepared = pages(10);
  const pending = prepared.map(() => deferred());
  const storage = {
    uploadObject: vi.fn(
      (_key: string, body: Buffer) => pending[body[3]].promise,
    ),
  };
  const attempted: string[] = [];
  const failure = new Error('R2 unavailable');
  const errorLog = vi
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => {});
  let settled = false;
  const result = uploadPreparedPages(prepared, storage, attempted).catch(
    (error: unknown) => {
      settled = true;
      return error;
    },
  );
  pending[0].reject(failure);
  await vi.waitFor(() => expect(pending[0].promise).rejects.toBe(failure));
  expect(settled).toBe(false);
  expect(errorLog).toHaveBeenCalledWith(
    expect.stringMatching(/upload\.page\.failed .* pageNumber=1/),
  );
  expect(storage.uploadObject).toHaveBeenCalledTimes(PAGE_UPLOAD_CONCURRENCY);
  pending[1].resolve('uploaded-after-failure');
  pending[2].reject(new Error('Another failure'));
  for (let index = 3; index < PAGE_UPLOAD_CONCURRENCY; index++) {
    pending[index].resolve('uploaded-after-failure');
  }
  expect(await result).toBe(failure);
  expect(storage.uploadObject).toHaveBeenCalledTimes(PAGE_UPLOAD_CONCURRENCY);
  expect(attempted).toEqual(
    prepared.slice(0, PAGE_UPLOAD_CONCURRENCY).map((page) => page.objectKey),
  );
});
