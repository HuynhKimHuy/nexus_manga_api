import { toVietnamDateTime } from '../../../common/time/vietnam-time.js';
import type { UserProfile } from '../entities/user-profile.entity.js';
import type { UserProfileResponse } from '../dto/user-profile-response.dto.js';

export function toUserProfileResponse(
  profile: UserProfile,
): UserProfileResponse {
  return {
    userId: profile.userId,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
    createdAt: toVietnamDateTime(profile.createdAt),
    updatedAt: toVietnamDateTime(profile.updatedAt),
  };
}
