import { registerSchema } from './register.dto.js';

const credentials = {
  email: 'user@example.com',
  password: '  PasswordABC123  ',
};

describe('RegisterDto', () => {
  it('normalizes email without changing password whitespace or casing', () => {
    expect(
      registerSchema.parse({ ...credentials, email: ' User@Example.com ' }),
    ).toEqual(credentials);
  });

  it.each([
    { email: 'invalid' },
    { email: 'a'.repeat(256) },
    { password: undefined },
    { password: null },
    { password: 'short' },
    { password: 'a'.repeat(129) },
    { profile: { displayName: 'An' } },
    { displayName: 'An' },
    { avatarUrl: null },
    { passwordHash: 'hash' },
    { role: 'ADMIN' },
    { status: 'ACTIVE' },
    { googleSub: 'google' },
    { emailVerifiedAt: new Date() },
    { id: 'user-id' },
  ])('rejects invalid or unrelated registration fields: %j', (patch) => {
    expect(registerSchema.safeParse({ ...credentials, ...patch }).success).toBe(
      false,
    );
  });
});
