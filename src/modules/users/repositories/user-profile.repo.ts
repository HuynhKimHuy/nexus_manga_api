import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager, type UpdateResult } from 'typeorm';
import { UserProfile } from '../entities/user-profile.entity.js';

import {
  createUserProfileSchema,
  type CreateUserProfileDto,
} from '../dto/create-user-profile.dto.js';
import {
  updateUserProfileSchema,
  type UpdateUserProfileDto,
} from '../dto/update-user-profile.dto.js';

@Injectable()
export class UserProfileRepo {
  constructor(
    @InjectRepository(UserProfile)
    private readonly userProfileRepo: Repository<UserProfile>,
  ) {}

  async findByUserId(userId: string): Promise<UserProfile | null> {
    return this.userProfileRepo.findOneBy({ userId });
  }

  async create(
    data: CreateUserProfileDto,
    manager?: EntityManager,
  ): Promise<UserProfile> {
    const repository = manager
      ? manager.getRepository(UserProfile)
      : this.userProfileRepo;
    const profile = repository.create(createUserProfileSchema.parse(data));
    return repository.save(profile);
  }

  async updateByUserId(
    userId: string,
    data: UpdateUserProfileDto,
  ): Promise<UpdateResult> {
    return this.userProfileRepo.update(
      { userId },
      updateUserProfileSchema.parse(data),
    );
  }
}
