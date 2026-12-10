import cookieParser from 'cookie-parser';
import type { INestApplication } from '@nestjs/common';
import { ApiResponseInterceptor } from '../common/response/api-response.interceptor.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalInterceptors(new ApiResponseInterceptor());
  app.useGlobalPipes(new ZodValidationPipe());
}
