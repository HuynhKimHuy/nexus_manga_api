import { verify } from 'argon2';
import { PasswordHashService } from './password-hash.service.js';

const service = new PasswordHashService();

describe('PasswordHashService', () => {
  it('uses Argon2id with a random salt and keeps password whitespace and casing significant', async () => {
    const password = '  PasswordABC123  ';
    const encoded = await service.hash(password);
    expect(encoded).toMatch(/^\$argon2id\$/);
    expect(encoded.length).toBeLessThanOrEqual(255);
    expect(await service.hash(password)).not.toBe(encoded);
    await expect(verify(encoded, password)).resolves.toBe(true);
    await expect(verify(encoded, password.trim())).resolves.toBe(false);
    await expect(verify(encoded, password.toLowerCase())).resolves.toBe(false);
  });
});
