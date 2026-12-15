import { ApiMultipartBody } from '../../../common/swagger/api-multipart-body.decorator.js';
import { z } from 'zod';
import {
  pageResponseSchema,
  batchPagesResponseSchema,
} from '../dto/page-response.dto.js';
import {
  apiSuccessResponseSchema,
  apiPaginatedResponseSchema,
} from '../../../common/response/api-response.js';
import { applyDecorators } from '@nestjs/common';
import {
  ApiConsumes,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiCommonErrors } from '../../../common/swagger/api-errors.decorator.js';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';
import {
  chapterResponseSchema,
  paginatedChaptersResponseSchema,
} from '../dto/chapter-response.dto.js';

export function ApiChapterControllerDocs() {
  return applyDecorators(
    ApiTags('Chapters'),
    ApiParam({ name: 'mangaId', format: 'uuid', description: 'Manga UUID' }),
    ApiCommonErrors(),
    ApiNotFoundResponse({
      description: 'MANGA_NOT_FOUND or CHAPTER_NOT_FOUND',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiListChaptersDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'List chapters of a manga with pagination and status filter',
      description:
        'Anonymous callers and readers see published chapters only. An active admin bearer token also allows draft chapters. An explicit draft filter returns an empty list for public readers.',
    }),
    ApiOkResponse({
      standardSchema: apiPaginatedResponseSchema(
        paginatedChaptersResponseSchema.shape.data,
      ),
    }),
  );
}

export function ApiGetChapterDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get a chapter of a manga',
      description:
        'Draft chapters require an active admin bearer token; otherwise return 404.',
    }),
    ApiParam({ name: 'id', format: 'uuid', description: 'Chapter UUID' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(chapterResponseSchema),
    }),
  );
}

export function ApiCreateChapterDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Create a chapter in a manga',
      description:
        'Send multipart body and images together. Number is a decimal string. JPEG, PNG and WebP pages are sorted naturally by filename. At least one image is required, max 100 images, 15 MiB each and 100 MiB combined. The chapter and ready pages are saved atomically and published immediately.',
    }),
    ApiConsumes('multipart/form-data'),
    ApiMultipartBody({
      schema: {
        type: 'object',
        required: ['number', 'images'],
        properties: {
          number: { type: 'string', example: '1.5' },
          title: { type: 'string', maxLength: 255 },
          status: { type: 'string', enum: ['published'], default: 'published' },
          images: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: { type: 'string', format: 'binary' },
          },
        },
      },
    }),
    ApiCreatedResponse({
      standardSchema: apiSuccessResponseSchema(chapterResponseSchema),
    }),
    ApiConflictResponse({
      description: 'CHAPTER_NUMBER_ALREADY_EXISTS',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiUpdateChapterDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Update a chapter of a manga',
      description: 'Provide at least one field. Manga ID comes from the URL.',
    }),
    ApiParam({ name: 'id', format: 'uuid', description: 'Chapter UUID' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(chapterResponseSchema),
    }),
    ApiConflictResponse({
      description: 'CHAPTER_NUMBER_ALREADY_EXISTS',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiDeleteChapterDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Delete a chapter of a manga' }),
    ApiParam({ name: 'id', format: 'uuid', description: 'Chapter UUID' }),
    ApiNoContentResponse({ description: 'Chapter deleted.' }),
  );
}

export function ApiChapterPagesControllerDocs() {
  return applyDecorators(ApiTags('Chapter pages'), ApiCommonErrors());
}

export function ApiUploadChapterPagesDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Upload pages sorted naturally by filename',
      description:
        'Admin only. Maximum 100 images, 15 MiB each and 100 MiB combined per request. Chapter must be draft.',
    }),
    ApiCreatedResponse({
      standardSchema: apiSuccessResponseSchema(batchPagesResponseSchema),
    }),
    ApiConsumes('multipart/form-data'),
    ApiMultipartBody({
      schema: {
        type: 'object',
        required: ['images'],
        properties: {
          images: {
            type: 'array',
            items: { type: 'string', format: 'binary' },
          },
          startPage: { type: 'integer', minimum: 1, default: 1 },
        },
      },
    }),
  );
}

export function ApiImportChapterPagesDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Import CBZ pages into a draft chapter' }),
    ApiCreatedResponse({
      standardSchema: apiSuccessResponseSchema(batchPagesResponseSchema),
    }),
    ApiConsumes('multipart/form-data'),
    ApiMultipartBody({
      schema: {
        type: 'object',
        required: ['archive'],
        properties: {
          archive: { type: 'string', format: 'binary' },
          startPage: { type: 'integer', minimum: 1, default: 1 },
        },
      },
    }),
  );
}

export function ApiUploadChapterPageDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Upload a page at an explicit reading position' }),
    ApiCreatedResponse({
      standardSchema: apiSuccessResponseSchema(pageResponseSchema),
    }),
    ApiConsumes('multipart/form-data'),
    ApiMultipartBody({
      schema: {
        type: 'object',
        required: ['image'],
        properties: { image: { type: 'string', format: 'binary' } },
      },
    }),
  );
}

export function ApiListChapterPagesDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Get chapter pages in reading order',
      description:
        'Published chapter pages are public. Draft chapter pages require an active admin bearer token; otherwise return 404.',
    }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(z.array(pageResponseSchema)),
    }),
  );
}
