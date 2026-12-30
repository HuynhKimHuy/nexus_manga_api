import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppController } from '../app.controller.js';
import { AppService } from '../app.service.js';
import { MangaController } from '../modules/mangas/mangas.controller.js';
import { MangaService } from '../modules/mangas/services/mangas.service.js';
import { GenresController } from '../modules/genres/genres.controller.js';
import { GenreService } from '../modules/genres/service/genre.service.js';
import { ChapterController } from '../modules/chapters/controllers/chapters.controller.js';
import { ChapterService } from '../modules/chapters/services/chapter.service.js';
import { ChapterPagesController } from '../modules/chapters/controllers/chapter-pages.controller.js';
import { ChapterPagesService } from '../modules/chapters/services/chapter-pages.service.js';
import { ChapterReadEventController } from '../modules/reads/controllers/chapter-read-event.controller.js';
import { ChapterReadEventService } from '../modules/reads/service/chapter-read-event.service.js';
import { setupApp } from './app.config.js';
import { setupSwagger } from './swagger.config.js';

describe('Swagger documentation', () => {
  let app: INestApplication<App>;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        AppController,
        MangaController,
        GenresController,
        ChapterController,
        ChapterPagesController,
        ChapterReadEventController,
      ],
      providers: [
        { provide: AppService, useValue: {} },
        { provide: MangaService, useValue: {} },
        { provide: GenreService, useValue: {} },
        { provide: ChapterService, useValue: {} },
        { provide: ChapterPagesService, useValue: {} },
        { provide: ChapterReadEventService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>({
      logger: false,
    });
    setupApp(app);
    setupSwagger(app);
    await app.init();
    document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test').setVersion('1.0').build(),
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('serves Swagger UI, assets, and JSON/YAML documents without a database', async () => {
    const server = app.getHttpServer();
    const ui = await request(server).get('/docs').expect(200);
    expect(ui.text).toContain('Nexus Manga API Docs');
    await request(server).get('/docs/swagger-ui.css').expect(200);
    const json = await request(server).get('/docs-json').expect(200);
    expect(json.body).toMatchObject({
      openapi: '3.0.0',
      info: { title: 'Nexus Manga API' },
      paths: document.paths,
    });
    const yaml = await request(server).get('/docs-yaml').expect(200);
    expect(yaml.text).toContain('/api/v1/mangas:');
  });

  it('derives strict create and partial update bodies from the validation schemas', () => {
    expect(document.paths['/api/v1/mangas']?.post?.requestBody).toMatchObject({
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['title', 'slug'],
            additionalProperties: false,
            properties: {
              title: { type: 'string', minLength: 1, maxLength: 255 },
              slug: { type: 'string', pattern: '^[a-z0-9-]+$' },
              status: { enum: ['ongoing', 'completed', 'hiatus', 'cancelled'] },
              releaseYear: {
                type: 'integer',
                minimum: 0,
                exclusiveMinimum: true,
              },
            },
            example: { title: 'One Piece', slug: 'one-piece' },
          },
        },
      },
    });
    expect(
      document.paths['/api/v1/mangas/{id}']?.patch?.requestBody,
    ).toMatchObject({
      content: {
        'application/json': {
          schema: {
            minProperties: 1,
            additionalProperties: false,
            example: { title: 'One Piece (updated)' },
          },
        },
      },
    });
    expect(
      JSON.stringify(document.paths['/api/v1/mangas/{id}']?.patch?.requestBody),
    ).not.toContain('"required":[');
  });

  it('documents optional pagination defaults, limits, filters, and UUID IDs', () => {
    expect(document.paths['/api/v1/mangas']?.get?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'page',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'integer',
            minimum: 1,
            default: 1,
          }),
        }),
        expect.objectContaining({
          name: 'limit',
          in: 'query',
          required: false,
          schema: expect.objectContaining({
            type: 'integer',
            minimum: 1,
            maximum: 50,
            default: 10,
          }),
        }),
        expect.objectContaining({
          name: 'status',
          in: 'query',
          required: false,
        }),
        expect.objectContaining({
          name: 'search',
          in: 'query',
          required: false,
          schema: expect.objectContaining({ minLength: 1, maxLength: 255 }),
        }),
      ]),
    );
    expect(
      document.paths['/api/v1/mangas/{id}']?.get?.parameters,
    ).toContainEqual(
      expect.objectContaining({
        name: 'id',
        in: 'path',
        required: true,
        schema: expect.objectContaining({ type: 'string', format: 'uuid' }),
      }),
    );
  });

  it('documents genre validation, admin access, conflicts and missing IDs', () => {
    const create = document.paths['/api/v1/genres']?.post;
    const update = document.paths['/api/v1/genres/{id}']?.patch;
    const remove = document.paths['/api/v1/genres/{id}']?.delete;
    expect(create?.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: {
            required: ['name', 'slug'],
            additionalProperties: false,
            properties: {
              name: { minLength: 1, maxLength: 100 },
              slug: { pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 100 },
              description: { nullable: true },
            },
          },
        },
      },
    });
    expect(update?.requestBody).toMatchObject({
      content: { 'application/json': { schema: { minProperties: 1 } } },
    });
    for (const operation of [create, update, remove]) {
      expect(operation?.security).toContainEqual({ bearer: [] });
      expect(operation?.responses['401']).toBeDefined();
      expect(operation?.responses['403']).toBeDefined();
    }
    for (const operation of [create, update]) {
      expect(operation?.responses['409']).toMatchObject({
        description: 'GENRE_SLUG_ALREADY_EXISTS',
      });
    }
    for (const operation of [update, remove]) {
      expect(operation?.responses['404']).toMatchObject({
        description: 'GENRE_NOT_FOUND',
      });
      expect(operation?.parameters).toContainEqual(
        expect.objectContaining({
          name: 'id',
          schema: expect.objectContaining({ format: 'uuid' }),
        }),
      );
    }
    expect(remove?.responses['204']).toBeDefined();
    expect(document.paths['/api/v1/genres']?.get?.security).toBeUndefined();
  });

  it('describes actual success and error response formats', () => {
    expect(document.paths['/api/v1/mangas']?.post?.responses).toMatchObject({
      '201': {
        content: {
          'application/json': {
            schema: {
              properties: {
                success: { enum: [true] },
                statusCode: { type: 'integer' },
                requestId: { format: 'uuid' },
                data: {
                  properties: {
                    id: { format: 'uuid' },
                    author: { type: 'string', nullable: true },
                    releaseYear: { type: 'integer', nullable: true },
                    views: { type: 'string' },
                    rating: { type: 'string' },
                    createdAt: { format: 'date-time' },
                  },
                },
              },
            },
          },
        },
      },
      '400': {
        content: {
          'application/json': {
            schema: {
              properties: {
                statusCode: { type: 'integer' },
                error: {
                  properties: {
                    code: {
                      enum: expect.arrayContaining(['VALIDATION_FAILED']),
                    },
                    details: { type: 'array' },
                  },
                },
                requestId: { type: 'string' },
                timestamp: { format: 'date-time' },
                path: { type: 'string' },
              },
            },
          },
        },
      },
      '409': { description: 'MANGA_SLUG_ALREADY_EXISTS' },
      '500': { description: 'INTERNAL_ERROR' },
    });
    expect(
      document.paths['/api/v1/mangas']?.get?.responses['200'],
    ).toMatchObject({
      content: {
        'application/json': {
          schema: {
            properties: {
              data: { type: 'array' },
              meta: { required: ['page', 'limit', 'total', 'totalPages'] },
            },
          },
        },
      },
    });
    expect(
      document.paths['/api/v1/mangas/{id}']?.get?.responses['404'],
    ).toMatchObject({ description: 'MANGA_NOT_FOUND' });
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1',
        '/api/v1/debug/db',
        '/api/v1/mangas',
        '/api/v1/mangas/{id}',
      ]),
    );
  });

  it('documents the shared JSON envelope for every response with a body', () => {
    for (const route of Object.values(document.paths)) {
      for (const method of ['get', 'post', 'patch', 'delete'] as const) {
        const operation = route[method];
        if (!operation) continue;
        for (const [status, response] of Object.entries(operation.responses)) {
          if (!response || '$ref' in response || status === '204') continue;
          expect(response.content?.['application/json']?.schema).toMatchObject({
            required: expect.arrayContaining([
              'success',
              'statusCode',
              'message',
              'data',
              'meta',
              'error',
              'requestId',
              'timestamp',
              'path',
            ]),
          });
        }
      }
    }
    expect(
      document.paths['/api/v1/mangas/{id}/cover']?.post?.responses['201'],
    ).toBeDefined();
  });

  it('documents recording a chapter read with optional authentication and a counted result', () => {
    const operation =
      document.paths['/api/v1/mangas/{mangaId}/chapters/{chapterId}/read']
        ?.post;
    expect(operation?.description).toContain('30 minutes');
    expect(operation?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            properties: {
              data: { properties: { counted: { type: 'boolean' } } },
            },
          },
        },
      },
    });
    for (const status of ['400', '401', '403', '404']) {
      expect(operation?.responses[status]).toBeDefined();
    }
  });

  it('keeps multipart documentation for cover, page batch, and CBZ import', () => {
    expect(document.paths['/api/v1/mangas/{id}/cover']?.post).toMatchObject({
      requestBody: {
        content: {
          'multipart/form-data': {
            schema: {
              required: ['coverImage'],
              properties: { coverImage: { format: 'binary' } },
            },
          },
        },
      },
    });
    expect(
      document.paths['/api/v1/mangas/{mangaId}/chapters/{chapterId}/pages']
        ?.post,
    ).toMatchObject({
      requestBody: {
        content: {
          'multipart/form-data': {
            schema: {
              required: ['images'],
              properties: {
                images: { type: 'array' },
                startPage: { type: 'integer', default: 1 },
              },
            },
          },
        },
      },
    });
    expect(
      document.paths[
        '/api/v1/mangas/{mangaId}/chapters/{chapterId}/pages/import'
      ]?.post,
    ).toMatchObject({
      requestBody: {
        content: {
          'multipart/form-data': {
            schema: {
              required: ['archive'],
              properties: { archive: { format: 'binary' } },
            },
          },
        },
      },
    });
  });
});
