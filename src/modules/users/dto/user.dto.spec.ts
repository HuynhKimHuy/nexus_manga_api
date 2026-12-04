import { createUserSchema } from './create-user.dto.js';
import { updateUserSchema } from './update-user.dto.js';
import { createUserProfileSchema } from './create-user-profile.dto.js';
import { updateUserProfileSchema } from './update-user-profile.dto.js';

const email = 'user@example.com';
const userId = '550e8400-e29b-41d4-a716-446655440000';

describe('User DTO validation', () => {
  it('accepts a Google user without a password and preserves identity casing', () => {
    const data = { email, googleSub: 'GoogleSubjectABC', passwordHash: null };
    expect(createUserSchema.parse(data)).toEqual(data);
  });

  it('preserves password hash casing and accepts a Date from the service', () => {
    const data = {
      email,
      passwordHash: '$2b$ExampleHashABC',
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    };
    expect(createUserSchema.parse(data)).toEqual(data);
  });

  it.each([
    { email: 'User@example.com' },
    { email: ' user@example.com ' },
    { email: 'invalid' },
    { email: 'a'.repeat(256) + '@example.com' },
    { role: 'MODERATOR' },
    { status: 'INACTIVE' },
    { passwordHash: '' },
    { passwordHash: 'a'.repeat(256) },
    { googleSub: '   ' },
    { googleSub: 'a'.repeat(256) },
    { emailVerifiedAt: '2026-01-01T00:00:00Z' },
    { emailVerifiedAt: new Date('invalid') },
    { password: 'plaintext-password' },
    { id: userId },
  ])('rejects invalid user input: %j', (patch) => {
    expect(createUserSchema.safeParse({ email, ...patch }).success).toBe(false);
  });

  it.each([{}, { email: undefined }, { role: undefined }])(
    'rejects an empty user update: %j',
    (data) => expect(updateUserSchema.safeParse(data).success).toBe(false),
  );

  it('allows nullable fields to be cleared without requiring email', () => {
    const data = { googleSub: null, passwordHash: null, emailVerifiedAt: null };
    expect(updateUserSchema.parse(data)).toEqual(data);
  });

  it.each(['USER', 'ADMIN'])('accepts role %s', (role) => {
    expect(updateUserSchema.safeParse({ role }).success).toBe(true);
  });

  it.each(['ACTIVE', 'BANNED'])('accepts status %s', (status) => {
    expect(updateUserSchema.safeParse({ status }).success).toBe(true);
  });
});

describe('User profile DTO validation', () => {
  it('trims display name while preserving Unicode and casing', () => {
    expect(
      createUserProfileSchema.parse({ userId, displayName: '  Nguyễn An  ' }),
    ).toEqual({ userId, displayName: 'Nguyễn An' });
  });

  it.each([
    { userId: 'invalid' },
    { displayName: ' \t\n ' },
    { displayName: 'a'.repeat(101) },
    { displayName: null },
    { avatarUrl: 'javascript:alert(1)' },
    { avatarUrl: 'ftp://example.com/avatar.png' },
    { avatarUrl: 'https://example.com/' + 'a'.repeat(500) },
    { user: { id: userId } },
  ])('rejects invalid profile input: %j', (patch) => {
    expect(
      createUserProfileSchema.safeParse({ userId, displayName: 'An', ...patch })
        .success,
    ).toBe(false);
  });

  it.each([{}, { bio: undefined }, { userId }, { createdAt: new Date() }])(
    'rejects empty updates and protected fields: %j',
    (data) =>
      expect(updateUserProfileSchema.safeParse(data).success).toBe(false),
  );

  it('allows clearing nullable profile fields', () => {
    const data = { avatarUrl: null, bio: null };
    expect(updateUserProfileSchema.parse(data)).toEqual(data);
  });

  it('accepts an HTTP avatar URL and trims surrounding whitespace', () => {
    expect(
      updateUserProfileSchema.parse({
        avatarUrl: ' https://example.com/a.png ',
      }),
    ).toEqual({ avatarUrl: 'https://example.com/a.png' });
  });
});
