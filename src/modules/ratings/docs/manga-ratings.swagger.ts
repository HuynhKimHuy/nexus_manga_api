import { applyDecorators } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { ApiCommonErrors } from '../../../common/swagger/api-errors.decorator.js';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';
import { apiSuccessResponseSchema } from '../../../common/response/api-response.js';

const summarySchema = z.object({
  averageScore: z.number().min(1).max(5).nullable(),
  ratingCount: z.number().int().nonnegative(),
});
const myRatingSchema = z.object({
  myScore: z.number().int().min(1).max(5).nullable(),
});
const noStoreHeaders = {
  'Cache-Control': {
    description: 'Personal responses must not be cached.',
    schema: { type: 'string' as const, example: 'no-store' },
  },
};

export function ApiMangaRatingsControllerDocs() {
  return applyDecorators(
    ApiTags('Manga ratings'),
    ApiCommonErrors(),
    ApiParam({ name: 'mangaId', format: 'uuid', description: 'Manga UUID' }),
    ApiNotFoundResponse({
      description: 'MANGA_NOT_FOUND',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiRatingSummaryDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get manga rating statistics',
      description:
        'Public. Returns a null average and zero count before the first vote.',
    }),
    ApiOkResponse({ standardSchema: apiSuccessResponseSchema(summarySchema) }),
  );
}

export function ApiMyRatingDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get my manga rating',
      description:
        'Returns myScore: null when the authenticated account has not voted.',
    }),
    ApiOkResponse({
      headers: noStoreHeaders,
      standardSchema: apiSuccessResponseSchema(myRatingSchema),
    }),
  );
}

export function ApiRateMangaDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Create or replace my manga rating',
      description:
        'Authenticated accounts only. Accepts an integer score from 1 to 5. The account is taken from the verified JWT. Replaces an existing vote without increasing the count.',
    }),
    ApiOkResponse({
      headers: noStoreHeaders,
      standardSchema: apiSuccessResponseSchema(
        summarySchema.extend({
          myScore: z.number().int().min(1).max(5),
        }),
      ),
    }),
  );
}
