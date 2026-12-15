import {
  Controller,
  Post,
  UploadedFiles,
  UseInterceptors,
  type INestApplication,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { boundedMemoryStorage } from './bounded-memory.storage.js';

@Controller('upload')
class UploadController {
  @Post()
  @UseInterceptors(
    FilesInterceptor('images', 2, {
      storage: boundedMemoryStorage(10),
      limits: { fileSize: 10, files: 2 },
    }),
  )
  upload(@UploadedFiles() files: Express.Multer.File[]) {
    return files.map((file) => file.buffer.toString());
  }
}

describe('Bounded multipart memory', () => {
  let app: INestApplication<App>;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UploadController],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });
  afterAll(async () => app.close());

  it('rejects a combined oversized request even when each file fits, then accepts a new request', async () => {
    await request(app.getHttpServer())
      .post('/upload')
      .attach('images', Buffer.alloc(6), '1.png')
      .attach('images', Buffer.alloc(6), '2.png')
      .expect(413);
    const accepted = await request(app.getHttpServer())
      .post('/upload')
      .attach('images', Buffer.from('12345'), '1.png')
      .attach('images', Buffer.from('67890'), '2.png')
      .expect(201);
    expect(accepted.body).toEqual(['12345', '67890']);
  });

  it('rejects excess files before the handler runs', async () => {
    await request(app.getHttpServer())
      .post('/upload')
      .attach('images', Buffer.alloc(1), '1.png')
      .attach('images', Buffer.alloc(1), '2.png')
      .attach('images', Buffer.alloc(1), '3.png')
      .expect(400);
  });
});
