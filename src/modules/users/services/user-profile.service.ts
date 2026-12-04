import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BusinessException } from '../../../common/exeptions/bussines.exeption.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import {
  updateUserProfileSchema,
  type UpdateUserProfileDto,
} from '../dto/update-user-profile.dto.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserRepo } from '../repositories/user.repo.js';
import { UserProfileVo } from '../vo/user-profile.vo.js';

@Injectable()
export class UserProfileService {
  constructor(
    private readonly profiles: UserProfileRepo,
    private readonly users: UserRepo,
    @InjectDataSource() private readonly database: DataSource,
  ) {}

  async findByUserId(userId: string): Promise<UserProfileVo> {
    const profile = await this.profiles.findByUserId(userId);
    if (!profile)
      throw new BusinessException(ErrorCode.USER_PROFILE_NOT_FOUND, {
        resourceId: userId,
      });
    return new UserProfileVo(profile);
  }

  async updateByUserId(
    userId: string,
    dto: UpdateUserProfileDto,
  ): Promise<UserProfileVo> {
    const data = updateUserProfileSchema.parse(dto);
    return this.database.transaction(async (manager) => {
      // Serialize profile initialization/updates for this user, even before a profile exists.
      const user = await this.users.findByIdForUpdate(userId, manager);
      if (!user)
        throw new BusinessException(ErrorCode.USER_NOT_FOUND, {
          resourceId: userId,
        });
      const profile = await this.profiles.findByUserId(userId, manager);
      const displayName = data.displayName ?? profile?.displayName;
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
            data.avatarUrl !== undefined
              ? data.avatarUrl
              : (profile?.avatarUrl ?? null),
          bio: data.bio !== undefined ? data.bio : (profile?.bio ?? null),
        },
        manager,
      );
      return new UserProfileVo(saved);
    });
  }
}
