import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exeptions/bussines.exeption.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { registerSchema, type RegisterDto } from '../dto/register.dto.js';
import type { User } from '../entities/user.entity.js';
import { UserRepo } from '../repositories/user.repo.js';
import { UserVo } from '../vo/user.vo.js';
import { PasswordHashService } from './password-hash.service.js';

@Injectable()
export class UserService {
  constructor(
    private readonly users: UserRepo,
    @InjectDataSource() private readonly database: DataSource,
    private readonly passwords: PasswordHashService,
  ) {}

  async register(dto: RegisterDto): Promise<UserVo> {
    const { email, password } = registerSchema.parse(dto);
    if (await this.users.findByEmail(email)) {
      throw new BusinessException(ErrorCode.USER_EMAIL_ALREADY_EXISTS);
    }
    const passwordHash = await this.passwords.hash(password);
    try {
      const user = await this.database.transaction((manager) =>
        this.users.create({ email, passwordHash }, manager),
      );
      return new UserVo(user);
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

  async findById(id: string): Promise<UserVo> {
    const user = await this.users.findById(id);
    if (!user)
      throw new BusinessException(ErrorCode.USER_NOT_FOUND, { resourceId: id });
    return new UserVo(user);
  }

  async findByEmail(email: string): Promise<UserVo | null> {
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    return user ? new UserVo(user) : null;
  }

  async findByGoogleSub(googleSub: string): Promise<UserVo | null> {
    const user = await this.users.findByGoogleSub(googleSub);
    return user ? new UserVo(user) : null;
  }

  // Internal authentication lookup; never expose this entity as an API response.
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users.findByEmailWithPassword(email.trim().toLowerCase());
  }
}
