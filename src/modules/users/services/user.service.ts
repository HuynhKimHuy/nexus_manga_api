import type { ListUsersQueryDto } from '../dto/list-users-query.dto.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import type { RegisterDto } from '../dto/register.dto.js';
import type { User } from '../entities/user.entity.js';
import { UserRepo } from '../repositories/user.repo.js';
import { toUserResponse } from '../mappers/user-response.mapper.js';
import type { UserResponse } from '../dto/user-response.dto.js';
import { PasswordHashService } from './password-hash.service.js';

@Injectable()
export class UserService {
  constructor(
    private readonly users: UserRepo,
    @InjectDataSource() private readonly database: DataSource,
    private readonly passwords: PasswordHashService,
  ) {}

  async register(dto: RegisterDto): Promise<UserResponse> {
    const { email, password } = dto;
    if (await this.users.findByEmail(email)) {
      throw new BusinessException(ErrorCode.USER_EMAIL_ALREADY_EXISTS);
    }
    const passwordHash = await this.passwords.hash(password);
    try {
      const user = await this.database.transaction((manager) =>
        this.users.create({ email, passwordHash }, manager),
      );
      return toUserResponse(user);
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const { code, constraint } = error.driverError as {
          code?: string;
          constraint?: string;
        };
        if (code === '23505' && constraint === 'tbl_users_email_key') {
          throw new BusinessException(ErrorCode.USER_EMAIL_ALREADY_EXISTS, {
            cause: error,
          });
        }
      }
      throw error;
    }
  }

  async list(query: ListUsersQueryDto) {
    const [users, total] = await this.users.list(query);
    return {
      data: users.map(toUserResponse),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findById(id: string): Promise<UserResponse> {
    const user = await this.users.findById(id);
    if (!user)
      throw new BusinessException(ErrorCode.USER_NOT_FOUND, { resourceId: id });
    return toUserResponse(user);
  }

  async findByEmail(email: string): Promise<UserResponse | null> {
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    return user ? toUserResponse(user) : null;
  }

  async findByGoogleSub(googleSub: string): Promise<UserResponse | null> {
    const user = await this.users.findByGoogleSub(googleSub);
    return user ? toUserResponse(user) : null;
  }

  // Internal authentication lookup; never expose this entity as an API response.
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users.findByEmailWithPassword(email.trim().toLowerCase());
  }
}
