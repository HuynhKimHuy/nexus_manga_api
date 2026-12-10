import { describe, expect, it } from 'vitest';
import { envSchema } from './env.schema.js';

const config = {
  PORT: '3000',
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_DB: 'test',
  POSTGRES_USER: 'test',
  POSTGRES_PASSWORD: 'test',
  JWT_ACCESS_SECRET: 'test-secret-with-at-least-32-characters',
  JWT_ACCESS_EXPIRES_IN: '900',
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY_ID: 'test-key',
  R2_SECRET_ACCESS_KEY: 'test-secret',
  R2_BUCKET_NAME: 'test-bucket',
};

describe('JWT configuration', () => {
  it('parses the token lifetime as a number of seconds', () => {
    expect(envSchema.parse(config).JWT_ACCESS_EXPIRES_IN).toBe(900);
  });

  it('parses the refresh lifetime and defaults to 30 days', () => {
    expect(envSchema.parse(config).JWT_REFRESH_EXPIRES_IN).toBe(2592000);
    expect(
      envSchema.parse({ ...config, JWT_REFRESH_EXPIRES_IN: '3600' })
        .JWT_REFRESH_EXPIRES_IN,
    ).toBe(3600);
  });

  it.each(['', '0', '-1', '1.5', '30d', 'invalid'])(
    'rejects an invalid refresh lifetime: %s',
    (expiresIn) => {
      expect(
        envSchema.safeParse({ ...config, JWT_REFRESH_EXPIRES_IN: expiresIn })
          .success,
      ).toBe(false);
    },
  );

  it.each([undefined, '', 'short'])(
    'rejects an invalid secret: %s',
    (secret) => {
      expect(
        envSchema.safeParse({ ...config, JWT_ACCESS_SECRET: secret }).success,
      ).toBe(false);
    },
  );

  it.each([undefined, '', '0', '-1', '1.5', '15m', 'invalid'])(
    'rejects an invalid token lifetime: %s',
    (expiresIn) => {
      expect(
        envSchema.safeParse({ ...config, JWT_ACCESS_EXPIRES_IN: expiresIn })
          .success,
      ).toBe(false);
    },
  );
});

describe('R2 configuration', () => {
  it('allows startup without a public cover URL', () => {
    expect(
      envSchema.safeParse({
        ...config,
        R2_PUBLIC_BASE_URL: 'https://images.example.com',
      }).success,
    ).toBe(true);
  });

  it.each([
    'postgres://user:password@localhost/db',
    'https://account.r2.cloudflarestorage.com',
  ])('defers cover URL validation until upload: %s', (url) => {
    expect(envSchema.safeParse({ ...config, R2_PUBLIC_URL: url }).success).toBe(
      true,
    );
  });

  it.each(['https://pub-test.r2.dev', 'https://images.example.com'])(
    'accepts a public image domain: %s',
    (url) => {
      expect(
        envSchema.safeParse({ ...config, R2_PUBLIC_URL: url }).success,
      ).toBe(true);
    },
  );
});
