import { Controller, Post, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AuthController } from '../auth.controller.js';
import { UserController } from '../../users/controllers/user.controller.js';
import { AuthAttemptGuard, LimitAuthAttempts } from './auth-attempt.guard.js';

@Controller()
class AttemptController {
  @Post('login')
  @LimitAuthAttempts('login')
  login() {
    return { ok: true };
  }
  @Post('register')
  @LimitAuthAttempts('register')
  register() {
    return { ok: true };
  }
  @Post('content')
  content() {
    return { ok: true };
  }
}

describe('AuthAttemptGuard HTTP', () => {
  it('attaches limits to the actual login and registration handlers', () => {
    expect(
      Reflect.getMetadata(
        'auth-attempt-limit',
        Reflect.get(AuthController.prototype, 'login'),
      ),
    ).toBe('login');
    expect(
      Reflect.getMetadata(
        'auth-attempt-limit',
        Reflect.get(UserController.prototype, 'register'),
      ),
    ).toBe('register');
    expect(
      Reflect.getMetadata(
        'auth-attempt-limit',
        Reflect.get(AuthController.prototype, 'refresh'),
      ),
    ).toBeUndefined();
  });
  let app: INestApplication<App>;
  let clock: number;
  beforeEach(async () => {
    clock = 1_800_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const module = await Test.createTestingModule({
      controllers: [AttemptController],
      providers: [{ provide: APP_GUARD, useClass: AuthAttemptGuard }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });
  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });
  const send = (path: string, email: string) =>
    request(app.getHttpServer()).post(path).send({ email });

  it('normalizes email, rejects excess login attempts and sends Retry-After', async () => {
    for (let i = 0; i < 20; i++)
      await send('/login', 'Reader@Example.com').expect(201);
    const response = await send('/login', ' reader@example.com ').expect(429);
    expect(response.headers['retry-after']).toBe('900');
    expect(JSON.stringify(response.body)).not.toContain('reader@example.com');
    await send('/login', 'other@example.com').expect(201);
    clock += 15 * 60_000;
    await send('/login', 'reader@example.com').expect(201);
  });
  it('limits registration separately without blocking content requests', async () => {
    for (let i = 0; i < 5; i++)
      await send('/register', 'reader@example.com').expect(201);
    await send('/register', 'reader@example.com').expect(429);
    await send('/login', 'reader@example.com').expect(201);
    for (let i = 0; i < 25; i++)
      await send('/content', 'reader@example.com').expect(201);
    clock += 60 * 60_000;
    await send('/register', 'reader@example.com').expect(201);
  });
  it('bounds login traffic when callers rotate email and spoof forwarding headers', async () => {
    for (let i = 0; i < 200; i++)
      await send('/login', `reader${i}@example.com`).expect(201);
    await send('/login', 'new@example.com')
      .set('X-Forwarded-For', '198.51.100.1')
      .expect(429);
    clock += 60_000;
    await send('/login', 'new@example.com').expect(201);
  });
  it('bounds registration traffic across different emails', async () => {
    for (let i = 0; i < 60; i++)
      await send('/register', `reader${i}@example.com`).expect(201);
    await send('/register', 'another@example.com').expect(429);
  });
});
