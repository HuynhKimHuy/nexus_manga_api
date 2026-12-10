import { makeUser, makeUserProfile } from '../../../../test/fixtures/user.js';
import { toUserResponse } from './user-response.mapper.js';
import { userResponseSchema } from '../dto/user-response.dto.js';
import { toUserProfileResponse } from './user-profile-response.mapper.js';
import { userProfileResponseSchema } from '../dto/user-profile-response.dto.js';

describe('Response mapping', () => {
  it('returns only account fields and serialized dates', () => {
    const user = Object.assign(
      makeUser({ googleSub: 'private-google-id', profile: makeUserProfile() }),
      { futureSecret: 'secret' },
    );
    const response = toUserResponse(user);
    expect(userResponseSchema.safeParse(response).success).toBe(true);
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
    expect(response.createdAt).toBe('2026-01-01T07:00:00.000+07:00');
    expect(Date.parse(response.createdAt)).toBe(user.createdAt.getTime());
    expect(response).not.toHaveProperty('profile');
    expect(JSON.stringify(response)).not.toContain('private-google-id');
  });

  it('returns only profile fields, excluding account relations', () => {
    const entity = Object.assign(makeUserProfile({ user: makeUser() }), {
      futureSecret: 'secret',
    });
    const response = toUserProfileResponse(entity);
    expect(userProfileResponseSchema.safeParse(response).success).toBe(true);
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
