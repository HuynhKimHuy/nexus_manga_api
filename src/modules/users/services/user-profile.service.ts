import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import type { UpdateUserProfileDto } from '../dto/update-user-profile.dto.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserRepo } from '../repositories/user.repo.js';
import { toUserProfileResponse } from '../mappers/user-profile-response.mapper.js';
import type { UserProfileResponse } from '../dto/user-profile-response.dto.js';

@Injectable()
export class UserProfileService {
  constructor(
    private readonly profiles: UserProfileRepo,
    private readonly users: UserRepo,
    @InjectDataSource() private readonly database: DataSource,
  ) {}

  async findByUserId(userId: string): Promise<UserProfileResponse> {
    const profile = await this.profiles.findByUserId(userId);
    if (!profile)
      throw new BusinessException(ErrorCode.USER_PROFILE_NOT_FOUND, {
        resourceId: userId,
      });
    return toUserProfileResponse(profile);
  }

  async updateByUserId(
    userId: string,
    dto: UpdateUserProfileDto,
  ): Promise<UserProfileResponse> {
    return this.database.transaction(async (manager) => {
      // Serialize profile initialization/updates for this user, even before a profile exists.
      const user = await this.users.findByIdForUpdate(userId, manager);
      if (!user)
        throw new BusinessException(ErrorCode.USER_NOT_FOUND, {
          resourceId: userId,
        });
      const profile = await this.profiles.findByUserId(userId, manager);
      const displayName = dto.displayName ?? profile?.displayName;
      if (displayName === undefined) {
        throw new BusinessException(ErrorCode.VALIDATION_FAILED, {
          details: [
            {
              field: 'displayName',
              message: 'Display name is required for the first profile update',
            },
          ],
        });
      }
      const saved = await this.profiles.save(
        {
          userId,
          displayName,
          avatarUrl:
            dto.avatarUrl !== undefined
              ? dto.avatarUrl
              : (profile?.avatarUrl ?? null),
          bio: dto.bio !== undefined ? dto.bio : (profile?.bio ?? null),
        },
        manager,
      );
      return toUserProfileResponse(saved);
    });
  }
}
