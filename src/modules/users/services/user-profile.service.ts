import { Injectable } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exeptions/bussines.exeption.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import {
  createUserProfileSchema,
  type CreateUserProfileDto,
} from '../dto/create-user-profile.dto.js';
import {
  updateUserProfileSchema,
  type UpdateUserProfileDto,
} from '../dto/update-user-profile.dto.js';
import type { UserProfile } from '../entities/user-profile.entity.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import { UserRepo } from '../repositories/user.repo.js';

@Injectable()
export class UserProfileService {
  constructor(
    private readonly userProfileRepo: UserProfileRepo,
    private readonly userRepo: UserRepo,
  ) {}

  async findByUserId(userId: string): Promise<UserProfile> {
    const profile = await this.userProfileRepo.findByUserId(userId);
    if (!profile) {
      throw new BusinessException(ErrorCode.USER_PROFILE_NOT_FOUND, {
        resourceId: userId,
      });
    }
    return profile;
  }

  // Backfill missing profiles for existing users; normal creation runs in UserService.
  async createUserProfile(dto: CreateUserProfileDto): Promise<UserProfile> {
    const data = createUserProfileSchema.parse(dto);
    const user = await this.userRepo.findById(data.userId);
    if (!user) {
      throw new BusinessException(ErrorCode.USER_NOT_FOUND, {
        resourceId: data.userId,
      });
    }
    if (await this.userProfileRepo.findByUserId(data.userId)) {
      throw new BusinessException(ErrorCode.USER_PROFILE_ALREADY_EXISTS, {
        resourceId: data.userId,
      });
    }
    try {
      return await this.userProfileRepo.create(data);
    } catch (error) {
      this.rethrowWriteError(error, data.userId);
    }
  }

  async updateByUserId(
    userId: string,
    dto: UpdateUserProfileDto,
  ): Promise<UserProfile> {
    const data = updateUserProfileSchema.parse(dto);
    await this.findByUserId(userId);
    try {
      const result = await this.userProfileRepo.updateByUserId(userId, data);
      if (result.affected === 0) {
        throw new BusinessException(ErrorCode.USER_PROFILE_NOT_FOUND, {
          resourceId: userId,
        });
      }
    } catch (error) {
      this.rethrowWriteError(error, userId);
    }
    return this.findByUserId(userId);
  }

  private rethrowWriteError(error: unknown, userId: string): never {
    if (error instanceof QueryFailedError) {
      const { code, constraint } = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (code === '23505' && constraint === 'tbl_user_profiles_pkey') {
        throw new BusinessException(ErrorCode.USER_PROFILE_ALREADY_EXISTS, {
          resourceId: userId,
          cause: error,
        });
      }
      if (code === '23503' && constraint === 'fk_user_profiles_user') {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND, {
          resourceId: userId,
          cause: error,
        });
      }
    }
    throw error;
  }
}
