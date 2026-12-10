import { toVietnamDateTime } from '../../../common/time/vietnam-time.js';
import type { User } from '../entities/user.entity.js';
import type { UserResponse } from '../dto/user-response.dto.js';

export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerifiedAt: user.emailVerifiedAt
      ? toVietnamDateTime(user.emailVerifiedAt)
      : null,
    createdAt: toVietnamDateTime(user.createdAt),
    updatedAt: toVietnamDateTime(user.updatedAt),
  };
}
