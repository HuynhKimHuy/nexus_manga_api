import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exeptions/bussines.exeption.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import {
  createUserSchema,
  type CreateUserDto,
} from '../dto/create-user.dto.js';
import {
  updateUserSchema,
  type UpdateUserDto,
} from '../dto/update-user.dto.js';
import type { User } from '../entities/user.entity.js';
import { UserRepo } from '../repositories/user.repo.js';
import type { UserProfileResult, UserResult } from '../type/user.type.js';
import type { UserProfile } from '../entities/user-profile.entity.js';
import { UserProfileRepo } from '../repositories/user-profile.repo.js';
import {
  createUserProfileSchema,
  type CreateUserProfileDto,
} from '../dto/create-user-profile.dto.js';

const initialProfileSchema = createUserProfileSchema.omit({ userId: true });

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepo,
    private readonly userProfileRepo: UserProfileRepo,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async findById(id: string): Promise<UserResult> {
    const user = await this.userRepo.findById(id);
    if (!user) {
      throw new BusinessException(ErrorCode.USER_NOT_FOUND, { resourceId: id });
    }
    return this.toResult(user);
  }

  async findByIdWithProfile(id: string): Promise<UserResult> {
    const user = await this.userRepo.findByIdWithProfile(id);
    if (!user) {
      throw new BusinessException(ErrorCode.USER_NOT_FOUND, { resourceId: id });
    }
    return this.toResult(user);
  }

  async findByEmail(email: string): Promise<UserResult | null> {
    const user = await this.userRepo.findByEmail(email.trim().toLowerCase());
    return user ? this.toResult(user) : null;
  }

  async findByGoogleSub(googleSub: string): Promise<UserResult | null> {
    const user = await this.userRepo.findByGoogleSub(googleSub);
    return user ? this.toResult(user) : null;
  }

  // Internal authentication lookup; callers must not expose this entity as a response.
  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.userRepo.findByEmailWithPassword(email.trim().toLowerCase());
  }

  // Internal persistence input: passwords must already be hashed by the caller.
  async createUser(
    dto: CreateUserDto,
    profileDto?: Omit<CreateUserProfileDto, 'userId'>,
  ): Promise<UserResult> {
    const data = createUserSchema.parse(dto);
    const profileData = initialProfileSchema.parse(
      profileDto ?? {
        displayName: data.email.split('@')[0].slice(0, 100),
      },
    );
    try {
      return await this.dataSource.transaction(async (manager) => {
        const user = await this.userRepo.create(data, manager);
        const profile = await this.userProfileRepo.create(
          { ...profileData, userId: user.id },
          manager,
        );
        return {
          ...this.toResult(user),
          profile: this.toProfileResult(profile),
        };
      });
    } catch (error) {
      this.rethrowWriteError(error);
    }
  }

  // Internal privileged update; HTTP callers need separate DTOs and authorization.
  async updateById(id: string, dto: UpdateUserDto): Promise<UserResult> {
    const data = updateUserSchema.parse(dto);
    await this.findById(id);
    try {
      const result = await this.userRepo.updateById(id, data);
      if (result.affected === 0) {
        throw new BusinessException(ErrorCode.USER_NOT_FOUND, {
          resourceId: id,
        });
      }
    } catch (error) {
      this.rethrowWriteError(error, id);
    }
    return this.findById(id);
  }

  private toResult(user: User): UserResult {
    const result: UserResult = {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
    if (user.profile !== undefined) {
      result.profile =
        user.profile === null ? null : this.toProfileResult(user.profile);
    }
    return result;
  }

  private toProfileResult(profile: UserProfile): UserProfileResult {
    return {
      userId: profile.userId,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }

  private rethrowWriteError(error: unknown, resourceId?: string): never {
    if (error instanceof QueryFailedError) {
      const { code, constraint } = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (code === '23505') {
        const businessCode =
          constraint === 'tbl_users_email_key'
            ? ErrorCode.USER_EMAIL_ALREADY_EXISTS
            : constraint === 'tbl_users_google_sub_key'
              ? ErrorCode.USER_GOOGLE_SUB_ALREADY_EXISTS
              : undefined;
        if (businessCode) {
          throw new BusinessException(businessCode, {
            resourceId,
            cause: error,
          });
        }
      }
    }
    throw error;
  }
}
