import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { Response } from 'express';
import { vi } from 'vitest';
import { HttpLogginMiddleWare } from './http-login.middleware.js';
import type { Requestwithcontext } from './RequestExeptionMiddleware.js';

describe('HttpLogginMiddleWare', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['finish', 'close', 'aborted'] as const)(
    'logs multipart arrival and pending progress, then clears the timer on %s',
    async (event) => {
      vi.useFakeTimers();
      const log = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => {});
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => {});
      const req = Object.assign(new EventEmitter(), {
        method: 'POST',
        requestId: 'req-upload',
        complete: false,
        headers: { 'content-type': 'multipart/form-data; boundary=example' },
      });
      const res = Object.assign(new EventEmitter(), { statusCode: 201 });
      new HttpLogginMiddleWare().use(
        req as unknown as Requestwithcontext,
        res as unknown as Response,
        vi.fn(),
      );
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(
          'upload.request.start requestId=req-upload stage=receiving',
        ),
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringContaining('stage=receiving'),
      );
      req.complete = true;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(warn).toHaveBeenLastCalledWith(
        expect.stringContaining('stage=processing'),
      );
      if (event === 'aborted') req.emit(event);
      else res.emit(event);
      if (event === 'finish') {
        res.emit('close');
        expect(warn).toHaveBeenCalledTimes(2);
      } else {
        expect(warn).toHaveBeenLastCalledWith(
          expect.stringContaining(
            event === 'close'
              ? 'upload.response.closed'
              : 'upload.request.aborted',
          ),
        );
      }
      const warnings = warn.mock.calls.length;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(warn).toHaveBeenCalledTimes(warnings);
    },
  );

  it('logs completion with the shared request ID and excludes request secrets', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const req = {
      method: 'POST',
      requestId: 'req-123',
      originalUrl:
        '/private/secret-path?token=secret-token&password=secret-password',
      headers: { authorization: 'Bearer secret-bearer' },
      body: { password: 'secret-body' },
    } as unknown as Requestwithcontext;
    const res = Object.assign(new EventEmitter(), { statusCode: 400 });
    const next = vi.fn();
    new HttpLogginMiddleWare().use(req, res as unknown as Response, next);
    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(log).not.toHaveBeenCalled();
    res.emit('finish');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^POST 400 requestId=req-123 \d+\.\d{2}ms$/),
    );
    expect(JSON.stringify(log.mock.calls)).not.toMatch(
      /secret-|authorization|password|token/,
    );
  });
});
