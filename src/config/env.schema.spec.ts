import { describe, expect, it } from 'vitest';
import { envSchema } from './env.schema.js';
import { testJwtKeys } from '../../test/fixtures/jwt.js';

const config = {
  PORT: '3000',
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_DB: 'test',
  POSTGRES_USER: 'test',
  POSTGRES_PASSWORD: 'test',
  JWT_ACCESS_PRIVATE_KEY_BASE64: Buffer.from(testJwtKeys.privateKey).toString(
    'base64',
  ),
  JWT_ACCESS_PUBLIC_KEY_BASE64: Buffer.from(testJwtKeys.publicKey).toString(
    'base64',
  ),
  JWT_ACCESS_EXPIRES_IN: '900',
  R2_ACCOUNT_ID: 'test-account',
  R2_ACCESS_KEY_ID: 'test-key',
  R2_SECRET_ACCESS_KEY: 'test-secret',
  R2_BUCKET_NAME: 'test-bucket',
};

describe('JWT configuration', () => {
  it('accepts the RSA test key pair without a shared secret', () => {
    const parsed = envSchema.parse(config);

    expect(parsed.JWT_ACCESS_PRIVATE_KEY_BASE64).toBe(
      config.JWT_ACCESS_PRIVATE_KEY_BASE64,
    );
    expect(parsed.JWT_ACCESS_PUBLIC_KEY_BASE64).toBe(
      config.JWT_ACCESS_PUBLIC_KEY_BASE64,
    );
  });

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

  describe.each([
    'JWT_ACCESS_PRIVATE_KEY_BASE64',
    'JWT_ACCESS_PUBLIC_KEY_BASE64',
  ] as const)('%s', (key) => {
    it('requires the key even when the other key is valid', () => {
      const candidate: Record<string, unknown> = { ...config };
      delete candidate[key];

      const result = envSchema.safeParse(candidate);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual([
          expect.objectContaining({ path: [key], code: 'invalid_type' }),
        ]);
      }
    });

    it.each([
      undefined,
      null,
      42,
      '',
      '   ',
      'short',
      'a'.repeat(31),
      ` ${'a'.repeat(31)} `,
    ])('rejects an invalid key value: %j', (value) => {
      const result = envSchema.safeParse({ ...config, [key]: value });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toEqual([
          expect.objectContaining({ path: [key] }),
        ]);
      }
    });

    it('trims surrounding whitespace from a valid RSA test key', () => {
      const parsed = envSchema.parse({
        ...config,
        [key]: ` \n${config[key]}\n `,
      });

      expect(parsed[key]).toBe(config[key]);
    });
  });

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
