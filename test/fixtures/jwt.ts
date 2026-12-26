import { generateKeyPairSync } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';

function generateTestKeys() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
}

// Ephemeral test-only keys; never load application keys or environment files.
export const testJwtKeys = generateTestKeys();
export const otherTestJwtKeys = generateTestKeys();

export function makeTestJwt(
  keys = testJwtKeys,
  expiresIn: number | null = 900,
): JwtService {
  return new JwtService({
    ...keys,
    signOptions: {
      algorithm: 'RS256',
      ...(expiresIn === null ? {} : { expiresIn }),
    },
    verifyOptions: { algorithms: ['RS256'] },
  });
}
