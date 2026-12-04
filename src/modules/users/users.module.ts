import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity.js';
import { UserProfile } from './entities/user-profile.entity.js';
import { UserRepo } from './repositories/user.repo.js';
import { UserProfileRepo } from './repositories/user-profile.repo.js';
import { UserService } from './services/user.service.js';
import { UserProfileService } from './services/user-profile.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([User, UserProfile])],
  providers: [UserRepo, UserProfileRepo, UserService, UserProfileService],
  exports: [UserService, UserProfileService],
})
export class UsersModule {}
