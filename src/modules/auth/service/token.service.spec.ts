import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service.js';

describe('TokenService refresh tokens', () => {
  const service = new TokenService(new JwtService(), new ConfigService());

  it('generates distinct URL-safe tokens containing 32 random bytes', () => {
    const first = service.generateRefreshToken();
    const second = service.generateRefreshToken();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(first, 'base64url')).toHaveLength(32);
    expect(second).not.toBe(first);
  });

  it('hashes tokens with SHA-256 as a 64-character hexadecimal string', () => {
    expect(service.hashRefreshToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('produces a stable hash and preserves token case', () => {
    const token = service.generateRefreshToken();
    const hash = service.hashRefreshToken(token);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(service.hashRefreshToken(token)).toBe(hash);
    expect(service.hashRefreshToken('Token')).not.toBe(
      service.hashRefreshToken('token'),
    );
  });
});
