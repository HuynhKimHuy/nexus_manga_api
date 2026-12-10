import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AppController } from './app.controller.js';
import { AppService, type DatabaseHealthResult } from './app.service.js';

const createQueryMock = () =>
  vi.fn<(sql: string) => Promise<DatabaseHealthResult[]>>();

describe('AppController', () => {
  let appController: AppController;
  let app: TestingModule;
  let query: ReturnType<typeof createQueryMock>;

  beforeEach(async () => {
    query = createQueryMock();
    app = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, { provide: DataSource, useValue: { query } }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  afterEach(async () => {
    await app?.close();
  });

  describe('getHello', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('getHealth', () => {
    it('should return a basic health status', () => {
      const result = appController.getHealth();

      expect(result.status).toBe('ok');
      expect(result.timestamp).toMatch(/\+07:00$/);
      expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
      expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('checkDb', () => {
    it('should execute the database health query and return its result', async () => {
      const result = [{ result: 1 }];
      query.mockResolvedValueOnce(result);

      await expect(appController.checkDb()).resolves.toEqual(result);
      expect(query).toHaveBeenCalledExactlyOnceWith('SELECT 1 as result');
    });

    it('should propagate database errors', async () => {
      const error = new Error('Database unavailable');
      query.mockRejectedValueOnce(error);

      await expect(appController.checkDb()).rejects.toBe(error);
      expect(query).toHaveBeenCalledExactlyOnceWith('SELECT 1 as result');
    });

    it.each([
      { name: 'empty result', result: [] },
      { name: 'unexpected result value', result: [{ result: 0 }] },
    ])(
      'should reject an invalid database health result: $name',
      async ({ result }) => {
        query.mockResolvedValueOnce(result);

        await expect(appController.checkDb()).rejects.toThrow(
          'Database health check failed',
        );
        expect(query).toHaveBeenCalledExactlyOnceWith('SELECT 1 as result');
      },
    );
  });
});
