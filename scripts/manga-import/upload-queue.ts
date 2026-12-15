export async function runUploadQueue<T, R>(
  items: T[],
  concurrency: number,
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw new Error('Concurrency must be an integer from 1 to 8');
  const results: R[] = [];
  let next = 0;
  let failure: unknown;
  let failed = false;
  // All active workers settle before an unexpected error is propagated.
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (!failed && next < items.length) {
        const index = next++;
        try {
          results[index] = await work(items[index], index);
        } catch (error) {
          failed = true;
          failure ??= error;
        }
      }
    }),
  );
  if (failed) throw failure;
  return results;
}

export function backoff(attempt: number): number {
  return 500 * 2 ** attempt;
}

export async function delay(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Import interrupted');
  await new Promise<void>((resolve, reject) => {
    const done = () => {
      signal?.removeEventListener('abort', abort);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new Error('Import interrupted'));
    };
    signal?.addEventListener('abort', abort, { once: true });
  });
}
