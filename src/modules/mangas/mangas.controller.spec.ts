import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { MangaController } from './mangas.controller.js';
import { MangaService } from './services/mangas.service.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';

const png = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAqf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/Al//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IYf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIAAwAAAB//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/Ef/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8Rf//Z',
  'base64',
);

describe('Manga controller', () => {
  let app: INestApplication<App>;
  const service = {
    findPaginated: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
    updateById: vi.fn().mockResolvedValue({ comicType: 'manhua' }),
    createManga: vi.fn().mockResolvedValue({ id: 'created' }),
    uploadCover: vi.fn().mockResolvedValue({ id: 'updated' }),
    deleteById: vi.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MangaController],
      providers: [{ provide: MangaService, useValue: service }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(new ZodValidationPipe());
    await app.init();
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterAll(async () => app?.close());

  it('creates manga details with JSON', async () => {
    const body = {
      title: 'Manga',
      slug: 'manga',
      status: 'ongoing',
      comicType: 'manga',
    };
    await request(app.getHttpServer()).post('/mangas').send(body).expect(201);
    expect(service.createManga).toHaveBeenCalledWith(body);
  });

  it('exposes public comic type options before the UUID route', async () => {
    const response = await request(app.getHttpServer())
      .get('/mangas/comic-types')
      .expect(200);
    expect(response.body).toEqual([
      { value: 'manga', label: 'Manga' },
      { value: 'manhwa', label: 'Manhwa' },
      { value: 'manhua', label: 'Manhua' },
      { value: 'comic', label: 'Comic phương Tây' },
      { value: 'vietnamese', label: 'Truyện Việt' },
      { value: 'other', label: 'Khác' },
      { value: 'unknown', label: 'Chưa phân loại' },
    ]);
  });

  it.each(['/mangas', '/mangas/paginated'])(
    'forwards combined comic type filters from %s',
    async (path) => {
      await request(app.getHttpServer())
        .get(path)
        .query({
          comicType: 'manhua',
          genre: 'action',
          status: 'ongoing',
          search: 'Dragon',
          page: 2,
          limit: 5,
        })
        .expect(200);
      expect(service.findPaginated).toHaveBeenCalledWith(
        2,
        5,
        'ongoing',
        'Dragon',
        'action',
        'manhua',
      );
    },
  );

  it('updates only the comic type', async () => {
    const id = 'e5969fe8-4968-49bc-b257-c56049f633b7';
    await request(app.getHttpServer())
      .patch(`/mangas/${id}`)
      .send({ comicType: 'manhua' })
      .expect(200);
    expect(service.updateById).toHaveBeenCalledWith(id, {
      comicType: 'manhua',
    });
  });

  it('rejects invalid type filters before calling the service', async () => {
    await request(app.getHttpServer())
      .get('/mangas?comicType=mangga')
      .expect(400);
    expect(service.findPaginated).not.toHaveBeenCalled();
  });

  it('deletes a manga and returns an empty 204 response', async () => {
    const id = 'e5969fe8-4968-49bc-b257-c56049f633b7';
    const response = await request(app.getHttpServer())
      .delete(`/mangas/${id}`)
      .expect(204);
    expect(response.text).toBe('');
    expect(service.deleteById).toHaveBeenCalledWith(id);
  });

  it('uploads the cover through the separate endpoint', async () => {
    await request(app.getHttpServer())
      .post('/mangas/e5969fe8-4968-49bc-b257-c56049f633b7/cover')
      .attach('coverImage', png, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    expect(service.uploadCover).toHaveBeenCalledWith(
      'e5969fe8-4968-49bc-b257-c56049f633b7',
      expect.objectContaining({ mimetype: 'image/jpeg' }),
    );
  });
});
