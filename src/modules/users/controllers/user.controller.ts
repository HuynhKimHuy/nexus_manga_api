import { LimitAuthAttempts } from '../../auth/guards/auth-attempt.guard.js';
import { Authorize } from '../../auth/decorators/authorization.decorator.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  listUsersQuerySchema,
  type ListUsersQueryDto,
} from '../dto/list-users-query.dto.js';
import { ApiListUsersDocs } from '../docs/user.swagger.js';
import { UserService } from '../services/user.service.js';
import { UserProfileService } from '../services/user-profile.service.js';
import { registerSchema, type RegisterDto } from '../dto/register.dto.js';
import {
  updateUserProfileSchema,
  type UpdateUserProfileDto,
} from '../dto/update-user-profile.dto.js';
import {
  ApiUserControllerDocs,
  ApiRegisterUserDocs,
  ApiGetUserDocs,
  ApiGetUserProfileDocs,
  ApiUpdateUserProfileDocs,
} from '../docs/user.swagger.js';

@Controller('users')
@ApiUserControllerDocs()
export class UserController {
  constructor(
    private readonly users: UserService,
    private readonly profiles: UserProfileService,
  ) {}

  @Post()
  @LimitAuthAttempts('register')
  @ApiRegisterUserDocs()
  register(@Body({ schema: registerSchema }) dto: RegisterDto) {
    return this.users.register(dto);
  }

  @Get()
  @Authorize('admin')
  @ApiListUsersDocs()
  list(@Query({ schema: listUsersQuerySchema }) query: ListUsersQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @Authorize('account-reader')
  @ApiGetUserDocs()
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.findById(id);
  }

  @Get(':id/profile')
  @ApiGetUserProfileDocs()
  findProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.findByUserId(id);
  }

  @Patch(':id/profile')
  @Authorize('profile-owner')
  @ApiUpdateUserProfileDocs()
  updateProfile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateUserProfileSchema }) dto: UpdateUserProfileDto,
  ) {
    return this.profiles.updateByUserId(id, dto);
  }
}
