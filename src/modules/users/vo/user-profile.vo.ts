import { z } from 'zod';
import type { UserProfile } from '../entities/user-profile.entity.js';

export const userProfileVoSchema = z.strictObject({
  userId: z.uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class UserProfileVo implements z.infer<typeof userProfileVoSchema> {
  readonly userId: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly bio: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;

  constructor(profile: UserProfile) {
    this.userId = profile.userId;
    this.displayName = profile.displayName;
    this.avatarUrl = profile.avatarUrl;
    this.bio = profile.bio;
    this.createdAt = profile.createdAt.toISOString();
    this.updatedAt = profile.updatedAt.toISOString();
  }
}
