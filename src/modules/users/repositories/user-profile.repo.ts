import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import { UserProfile } from '../entities/user-profile.entity.js';

@Injectable()
export class UserProfileRepo {
  constructor(
    @InjectRepository(UserProfile)
    private readonly profiles: Repository<UserProfile>,
  ) {}

  findByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<UserProfile | null> {
    const repository = manager
      ? manager.getRepository(UserProfile)
      : this.profiles;
    return repository.findOneBy({ userId });
  }

  async save(
    data: Pick<UserProfile, 'userId' | 'displayName' | 'avatarUrl' | 'bio'>,
    manager: EntityManager,
  ): Promise<UserProfile> {
    const repository = manager.getRepository(UserProfile);
    await repository.save(repository.create(data));
    return repository.findOneByOrFail({ userId: data.userId });
  }
}
