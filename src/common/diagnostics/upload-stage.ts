import { Logger } from '@nestjs/common';

const logger = new Logger('UploadDiagnostics');
export const UPLOAD_PROGRESS_INTERVAL_MS = 15_000;

export async function traceUploadStage<T>(
  context: string,
  stage: string,
  work: () => Promise<T>,
  progress: () => string = () => '',
): Promise<T> {
  const started = performance.now();
  const details = () =>
    `${context} stage=${stage} elapsedMs=${Math.round(performance.now() - started)} ${progress()}`.trim();
  logger.log(`upload.stage.start ${details()}`);
  const timer = setInterval(() => {
    logger.warn(`upload.stage.waiting ${details()}`);
  }, UPLOAD_PROGRESS_INTERVAL_MS);
  timer.unref();
  try {
    const result = await work();
    logger.log(`upload.stage.done ${details()}`);
    return result;
  } catch (error) {
    logger.error(`upload.stage.failed ${details()}`);
    throw error;
  } finally {
    clearInterval(timer);
  }
}
