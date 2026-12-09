import { makeUser, makeUserProfile } from '../../../../test/fixtures/user.js';
import { UserVo, userVoSchema } from './user.vo.js';
import { UserProfileVo, userProfileVoSchema } from './user-profile.vo.js';

describe('Response VOs', () => {
  it('returns only account fields and serialized dates', () => {
    const user = Object.assign(
      makeUser({ googleSub: 'private-google-id', profile: makeUserProfile() }),
      { futureSecret: 'secret' },
    );
    const response = new UserVo(user);
    expect(userVoSchema.safeParse(response).success).toBe(true);
    expect(Object.keys(response).sort()).toEqual(
      [
        'id',
        'email',
        'role',
        'status',
        'emailVerifiedAt',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
    expect(response.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(response).not.toHaveProperty('profile');
    expect(JSON.stringify(response)).not.toContain('private-google-id');
  });

  it('returns only profile fields, excluding account relations', () => {
    const entity = Object.assign(makeUserProfile({ user: makeUser() }), {
      futureSecret: 'secret',
    });
    const response = new UserProfileVo(entity);
    expect(userProfileVoSchema.safeParse(response).success).toBe(true);
    expect(Object.keys(response).sort()).toEqual(
      [
        'userId',
        'displayName',
        'avatarUrl',
        'bio',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
    expect(response).not.toHaveProperty('user');
  });
});
