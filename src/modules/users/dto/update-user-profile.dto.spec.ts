import { updateUserProfileSchema } from './update-user-profile.dto.js';

describe('UpdateUserProfileDto', () => {
  it('trims profile values and preserves Unicode', () => {
    expect(
      updateUserProfileSchema.parse({
        displayName: ' Nguyễn An ',
        avatarUrl: ' https://example.com/avatar.png ',
        bio: ' Reader ',
      }),
    ).toEqual({
      displayName: 'Nguyễn An',
      avatarUrl: 'https://example.com/avatar.png',
      bio: 'Reader',
    });
  });

  it('accepts partial updates and clearing nullable fields', () => {
    expect(
      updateUserProfileSchema.parse({ bio: null, avatarUrl: null }),
    ).toEqual({ bio: null, avatarUrl: null });
  });

  it.each([
    {},
    { bio: undefined },
    { displayName: ' ' },
    { displayName: null },
    { displayName: 'a'.repeat(101) },
    { avatarUrl: 'javascript:alert(1)' },
    { avatarUrl: 'ftp://example.com/avatar.png' },
    { avatarUrl: 'https://example.com/' + 'a'.repeat(500) },
    { userId: 'id' },
    { role: 'ADMIN' },
    { email: 'user@example.com' },
    { password: 'PasswordABC123' },
    { createdAt: new Date() },
  ])('rejects invalid or unrelated profile fields %j', (data) => {
    expect(updateUserProfileSchema.safeParse(data).success).toBe(false);
  });
});
