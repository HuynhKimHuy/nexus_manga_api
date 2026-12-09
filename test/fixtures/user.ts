import { User } from '../../src/modules/users/entities/user.entity.js';
import { UserProfile } from '../../src/modules/users/entities/user-profile.entity.js';
import {
  UserRole,
  UserStatus,
} from '../../src/modules/users/enums/user.enum.js';

export function makeUser(overrides: Partial<User> = {}): User {
  return Object.assign(new User(), {
    id: '550e8400-e29b-41d4-a716-446655440000',
    email: 'user@example.com',
    passwordHash: 'encoded-hash',
    googleSub: null,
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    emailVerifiedAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });
}

export function makeUserProfile(
  overrides: Partial<UserProfile> = {},
): UserProfile {
  return Object.assign(new UserProfile(), {
    userId: '550e8400-e29b-41d4-a716-446655440000',
    displayName: 'Nguyễn An',
    avatarUrl: null,
    bio: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });
}
