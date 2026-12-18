import type { ListUsersQueryDto } from '../dto/list-users-query.dto.js';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type EntityManager } from 'typeorm';
import { User } from '../entities/user.entity.js';

@Injectable()
export class UserRepo {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  list({ page, limit, search }: ListUsersQueryDto): Promise<[User[], number]> {
    const query = this.users.createQueryBuilder('user');
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      query.where(
        '(user.email ILIKE :search OR CAST(user.id AS text) ILIKE :search)',
        { search: `%${escaped}%` },
      );
    }
    return query
      .orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  findByIdForUpdate(id: string, manager: EntityManager): Promise<User | null> {
    return manager
      .getRepository(User)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOneBy({ email });
  }

  findByGoogleSub(googleSub: string): Promise<User | null> {
    return this.users.findOneBy({ googleSub });
  }

  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  create(
    data: Pick<User, 'email' | 'passwordHash'>,
    manager: EntityManager,
  ): Promise<User> {
    const repository = manager.getRepository(User);
    return repository.save(repository.create(data));
  }
}
