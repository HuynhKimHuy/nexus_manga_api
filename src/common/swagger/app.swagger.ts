import { vietnamDateTimeSchema } from '../dto/vietnam-datetime.dto.js';
import { applyDecorators } from '@nestjs/common';
import {
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { apiSuccessResponseSchema } from '../response/api-response.js';
import { apiErrorResponseSchema } from '../filter/errors/api-error.schema.js';

export function ApiAppControllerDocs() {
  return applyDecorators(ApiTags('App'));
}

export function ApiHealthDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Check API health' }),
    ApiProduces('application/json'),
    ApiOkResponse({
      description: 'The API is running',
      standardSchema: apiSuccessResponseSchema(
        z.object({
          status: z.literal('ok'),
          timestamp: vietnamDateTimeSchema,
          uptimeSeconds: z.number().int().nonnegative(),
        }),
      ),
    }),
  );
}

export function ApiGreetingDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Get the API greeting' }),
    ApiProduces('application/json'),
    ApiOkResponse({ standardSchema: apiSuccessResponseSchema(z.string()) }),
  );
}

export function ApiDatabaseHealthDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Check the database connection' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(
        z.array(z.object({ result: z.number().int() })),
      ),
    }),
    ApiInternalServerErrorResponse({
      description: 'INTERNAL_ERROR',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}
