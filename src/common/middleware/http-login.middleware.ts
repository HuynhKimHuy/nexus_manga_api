import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { Response, NextFunction } from 'express';
import type { Requestwithcontext } from './RequestExeptionMiddleware.js';
import { UPLOAD_PROGRESS_INTERVAL_MS } from '../diagnostics/upload-stage.js';

@Injectable()
export class HttpLogginMiddleWare implements NestMiddleware {
  private readonly logger = new Logger(HttpLogginMiddleWare.name);
  use(req: Requestwithcontext, res: Response, next: NextFunction): void {
    const start = performance.now();
    const upload =
      req.method === 'POST' &&
      req.headers['content-type']?.startsWith('multipart/form-data');
    let timer: ReturnType<typeof setInterval> | undefined;
    let finished = false;
    if (upload) {
      const details = () =>
        `requestId=${req.requestId} stage=${req.complete ? 'processing' : 'receiving'} elapsedMs=${Math.round(performance.now() - start)}`;
      this.logger.log(`upload.request.start ${details()}`);
      timer = setInterval(() => {
        this.logger.warn(`upload.request.waiting ${details()}`);
      }, UPLOAD_PROGRESS_INTERVAL_MS);
      timer.unref();
      req.once('aborted', () => {
        clearInterval(timer);
        this.logger.warn(`upload.request.aborted ${details()}`);
      });
      res.once('close', () => {
        clearInterval(timer);
        if (!finished) this.logger.warn(`upload.response.closed ${details()}`);
      });
    }

    res.on('finish', () => {
      finished = true;
      clearInterval(timer);
      const duration = performance.now() - start;
      this.logger.log(
        `${req.method} ${res.statusCode} requestId=${req.requestId} ${duration.toFixed(2)}ms`,
      );
    });
    next();
  }
}
