import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  StreamableFile,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppController } from '../../app.controller.js';
import { AppService } from '../../app.service.js';
import { setupApp } from '../../config/app.config.js';
import { apiErrorResponseSchema } from '../filter/errors/api-error.schema.js';
import { GobalExeptionfilter } from '../filter/gobal.exeption.js';
import {
  apiSuccessResponseSchema,
  paginationMetaSchema,
} from './api-response.js';
import { z } from 'zod';

const meta = { page: 2, limit: 10, total: 11, totalPages: 2 };

@Controller('response-test')
class ResponseTestController {
  @Get('list')
  list() {
    return { data: [{ id: 1 }], meta };
  }

  @Get('dates')
  dates() {
    return {
      createdAt: new Date('2026-12-31T18:30:00.123Z'),
      children: [{ updatedAt: new Date('2026-12-10T12:00:00.000Z') }],
      emailVerifiedAt: null,
      title: '2026-12-10T12:00:00.000Z',
    };
  }

  @Get('dated-list')
  datedList() {
    return {
      data: [{ createdAt: new Date('2026-12-10T12:00:00.000Z') }],
      meta,
    };
  }

  @Get('empty-list')
  emptyList() {
    return { data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } };
  }

  @Get('object')
  object() {
    return { data: 'domain value', meta: 'domain metadata' };
  }

  @Post()
  create() {
    return { id: 1 };
  }

  @Get('empty')
  empty() {
    return undefined;
  }

  @Delete()
  @HttpCode(204)
  remove() {}

  @Get('bad-request')
  badRequest() {
    throw new BadRequestException('Invalid input');
  }

  @Get('server-error')
  serverError() {
    throw new Error('secret database password');
  }

  @Get('file')
  file() {
    return new StreamableFile(Buffer.from('file contents'), {
      type: 'application/octet-stream',
    });
  }
}

describe('Global API response HTTP contract', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AppController, ResponseTestController],
      providers: [
        AppService,
        {
          provide: DataSource,
          useValue: { query: async () => [{ result: 1 }] },
        },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    setupApp(app);
    app.useGlobalFilters(new GobalExeptionfilter());
    await app.init();
  });

  afterAll(async () => app.close());

  it.each([
    ['/api/v1', 'Hello World!'],
    ['/api/v1/debug/db', [{ result: 1 }]],
    [
      '/api/v1/response-test/object',
      { data: 'domain value', meta: 'domain metadata' },
    ],
    ['/api/v1/response-test/empty', null],
  ])(
    'wraps payloads at %s and returns matching request metadata',
    async (path, data) => {
      const result = await request(app.getHttpServer())
        .get(path + '?token=private')
        .expect(200);
      expect(result.headers['content-type']).toContain('application/json');
      expect(result.body).toEqual({
        success: true,
        statusCode: 200,
        message: 'OK',
        data,
        meta: null,
        error: null,
        requestId: result.headers['x-request-id'],
        timestamp: expect.any(String),
        path,
      });
      expect(
        apiSuccessResponseSchema(z.unknown()).safeParse(result.body).success,
      ).toBe(true);
      expect(JSON.stringify(result.body)).not.toContain('private');
      expect(result.body.timestamp).toMatch(/\+07:00$/);
    },
  );

  it('returns entity dates and nested arrays in Vietnam time while preserving ordinary text', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/response-test/dates')
      .expect(200);
    expect(result.body.data).toEqual({
      createdAt: '2027-01-01T01:30:00.123+07:00',
      children: [{ updatedAt: '2026-12-10T19:00:00.000+07:00' }],
      emailVerifiedAt: null,
      title: '2026-12-10T12:00:00.000Z',
    });
    const page = await request(app.getHttpServer())
      .get('/api/v1/response-test/dated-list')
      .expect(200);
    expect(page.body.data).toEqual([
      { createdAt: '2026-12-10T19:00:00.000+07:00' },
    ]);
    expect(page.body.meta).toEqual(meta);
  });

  it('uses Vietnam time for both the health payload and response metadata', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);
    expect(result.body.timestamp).toMatch(/\+07:00$/);
    expect(result.body.data.timestamp).toMatch(/\+07:00$/);
  });

  it('uses the actual 201 status and preserves the created entity', async () => {
    const result = await request(app.getHttpServer())
      .post('/api/v1/response-test')
      .expect(201);
    expect(result.body).toMatchObject({
      success: true,
      statusCode: 201,
      message: 'Created',
      data: { id: 1 },
    });
  });

  it.each(['list', 'empty-list'])(
    'keeps paginated %s data and metadata at the top level',
    async (route) => {
      const result = await request(app.getHttpServer())
        .get('/api/v1/response-test/' + route)
        .expect(200);
      expect(result.body.success).toBe(true);
      expect(Array.isArray(result.body.data)).toBe(true);
      expect(paginationMetaSchema.safeParse(result.body.meta).success).toBe(
        true,
      );
      expect(result.body.meta).toEqual(
        route === 'list'
          ? meta
          : { page: 1, limit: 10, total: 0, totalPages: 0 },
      );
    },
  );

  it.each([
    ['bad-request', 400, 'BAD_REQUEST', 'Invalid input'],
    ['server-error', 500, 'INTERNAL_ERROR', 'Internal server error'],
    ['missing', 404, 'NOT_FOUND', expect.any(String)],
  ])(
    'returns the shared error envelope for %s',
    async (route, status, code, message) => {
      const result = await request(app.getHttpServer())
        .get('/api/v1/response-test/' + route)
        .expect(status);
      expect(result.body).toMatchObject({
        success: false,
        statusCode: status,
        message,
        data: null,
        meta: null,
        error: { code, message },
        requestId: result.headers['x-request-id'],
      });
      expect(apiErrorResponseSchema.safeParse(result.body).success).toBe(true);
      expect(JSON.stringify(result.body)).not.toContain('secret');
      expect(result.body.timestamp).toMatch(/\+07:00$/);
    },
  );

  it('preserves empty 204 and HEAD bodies and request IDs', async () => {
    const deleted = await request(app.getHttpServer())
      .delete('/api/v1/response-test')
      .expect(204);
    const head = await request(app.getHttpServer())
      .head('/api/v1/health')
      .expect(200);
    expect(deleted.text).toBe('');
    expect(head.text).toBeUndefined();
    expect(deleted.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(head.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('preserves streamed files', async () => {
    const result = await request(app.getHttpServer())
      .get('/api/v1/response-test/file')
      .expect(200);
    expect(result.headers['content-type']).toBe('application/octet-stream');
    expect(result.body.toString()).toBe('file contents');
  });

  it('documents the envelope and domain payload on application routes', async () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Test').setVersion('1').build(),
    );
    for (const path of ['/api/v1', '/api/v1/health', '/api/v1/debug/db']) {
      const response = await request(app.getHttpServer()).get(path).expect(200);
      const documented = doc.paths[path]?.get?.responses['200'];
      expect(documented).toMatchObject({
        content: {
          'application/json': {
            schema: {
              required: expect.arrayContaining(Object.keys(response.body)),
              properties: {
                success: { enum: [true] },
                error: { nullable: true, enum: [null] },
                data: expect.any(Object),
              },
            },
          },
        },
      });
    }
  });
});
