import type { User } from '../entities/user.entity.js';
import type { UserProfile } from '../entities/user-profile.entity.js';

export type UserProfileResult = Pick<
  UserProfile,
  'userId' | 'displayName' | 'avatarUrl' | 'bio' | 'createdAt' | 'updatedAt'
>;

export type UserResult = Pick<
  User,
  | 'id'
  | 'email'
  | 'role'
  | 'status'
  | 'emailVerifiedAt'
  | 'createdAt'
  | 'updatedAt'
> & {
  profile?: UserProfileResult | null;
};
