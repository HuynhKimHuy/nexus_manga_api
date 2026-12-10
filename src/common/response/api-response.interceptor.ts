import {
  toVietnamDateTime,
  serializeVietnamDates,
} from '../time/vietnam-time.js';
import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import {
  Injectable,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { map, type Observable } from 'rxjs';
import type { Requestwithcontext } from '../middleware/RequestExeptionMiddleware.js';
import { isPaginatedResult, type ApiSuccessResponse } from './api-response.js';

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Requestwithcontext>();
    const response = http.getResponse<Response>();
    const requestId = (request.requestId ??= randomUUID());
    response.setHeader('X-Request-ID', requestId);

    return next.handle().pipe(
      map((result: unknown) => {
        // These statuses have no HTTP body. Files retain their binary response.
        if (
          response.statusCode === 204 ||
          response.statusCode === 304 ||
          result instanceof StreamableFile
        ) {
          return result;
        }
        const paginated = isPaginatedResult(result);
        const body: ApiSuccessResponse<unknown> = {
          success: true,
          statusCode: response.statusCode,
          message: STATUS_CODES[response.statusCode] ?? 'Success',
          data: serializeVietnamDates(
            paginated ? result.data : (result ?? null),
          ),
          meta: paginated ? result.meta : null,
          error: null,
          requestId,
          timestamp: toVietnamDateTime(new Date()),
          path: (request.originalUrl || request.url).split('?')[0],
        };
        return body;
      }),
    );
  }
}
