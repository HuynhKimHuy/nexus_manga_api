import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  IsNull,
  Repository,
  type EntityManager,
  type UpdateResult,
} from 'typeorm';
import { UserSession } from '../entities/user-session.entity.js';

@Injectable()
export class SessionRepo {
  constructor(
    @InjectRepository(UserSession)
    private readonly sessions: Repository<UserSession>,
  ) {}

  private getRepository(manager?: EntityManager): Repository<UserSession> {
    return manager ? manager.getRepository(UserSession) : this.sessions;
  }

  create(
    data: Pick<UserSession, 'userId' | 'expiresAt'>,
    manager?: EntityManager,
  ): Promise<UserSession> {
    const repository = this.getRepository(manager);
    return repository.save(repository.create(data));
  }

  findById(id: string, manager?: EntityManager): Promise<UserSession | null> {
    return this.getRepository(manager).findOneBy({ id });
  }

  // The caller must supply the manager from an active transaction.
  findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<UserSession | null> {
    return manager.getRepository(UserSession).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  revokeById(id: string, manager?: EntityManager): Promise<UpdateResult> {
    return this.getRepository(manager).update(
      { id, revokedAt: IsNull() },
      { revokedAt: () => 'CURRENT_TIMESTAMP' },
    );
  }

  updateLastUsedAt(id: string, manager?: EntityManager): Promise<UpdateResult> {
    return this.getRepository(manager).update(
      { id, revokedAt: IsNull() },
      { lastUsedAt: () => 'CURRENT_TIMESTAMP' },
    );
  }

  revokeByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<UpdateResult> {
    return this.getRepository(manager).update(
      { userId, revokedAt: IsNull() },
      { revokedAt: () => 'CURRENT_TIMESTAMP' },
    );
  }
}
