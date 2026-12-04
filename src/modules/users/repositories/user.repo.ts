import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager, type UpdateResult } from 'typeorm';
import { User } from '../entities/user.entity.js';

import {
  createUserSchema,
  type CreateUserDto,
} from '../dto/create-user.dto.js';
import {
  updateUserSchema,
  type UpdateUserDto,
} from '../dto/update-user.dto.js';

@Injectable()
export class UserRepo {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  async findById(id: string): Promise<User | null> {
    return this.userRepo.findOneBy({ id });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepo.findOneBy({ email });
  }

  async findByGoogleSub(googleSub: string): Promise<User | null> {
    return this.userRepo.findOneBy({ googleSub });
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findByIdWithProfile(id: string): Promise<User | null> {
    return this.userRepo.findOne({
      where: { id },
      relations: { profile: true },
    });
  }

  async create(data: CreateUserDto, manager?: EntityManager): Promise<User> {
    const repository = manager ? manager.getRepository(User) : this.userRepo;
    const user = repository.create(createUserSchema.parse(data));
    return repository.save(user);
  }

  async updateById(id: string, data: UpdateUserDto): Promise<UpdateResult> {
    return this.userRepo.update(id, updateUserSchema.parse(data));
  }
}
