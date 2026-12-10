import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  createPostgresTestApp,
  postgresTestsEnabled,
} from './helpers/postgres-test-app.js';

describe.skipIf(!postgresTestsEnabled)('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createPostgresTestApp();
  }, 30000);

  it('/api/v1/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.status).toBe('ok');
        expect(typeof body.timestamp).toBe('string');
        expect(body.data.uptimeSeconds).toBeGreaterThanOrEqual(0);
      });
  });

  it('/api/v1 (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data).toBe('Hello World!');
      });
  });

  it('/api/v1/debug/db (GET)', () => {
    return request(app.getHttpServer())
      .get('/api/v1/debug/db')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data).toEqual([{ result: 1 }]);
      });
  });

  afterAll(async () => {
    await app?.close();
  });
});
