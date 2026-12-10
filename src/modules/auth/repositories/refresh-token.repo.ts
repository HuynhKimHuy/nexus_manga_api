import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  IsNull,
  Repository,
  type EntityManager,
  type UpdateResult,
} from 'typeorm';
import { RefreshToken } from '../entities/refresh-token.entity.js';

@Injectable()
export class RefreshTokenRepo {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly tokens: Repository<RefreshToken>,
  ) {}

  private getRepository(manager?: EntityManager): Repository<RefreshToken> {
    return manager ? manager.getRepository(RefreshToken) : this.tokens;
  }

  create(
    data: Pick<RefreshToken, 'sessionId' | 'tokenHash' | 'expiresAt'>,
    manager?: EntityManager,
  ): Promise<RefreshToken> {
    const repository = this.getRepository(manager);
    return repository.save(repository.create(data));
  }

  findByHash(
    tokenHash: string,
    manager?: EntityManager,
  ): Promise<RefreshToken | null> {
    return this.getRepository(manager).findOneBy({ tokenHash });
  }

  markAsUsed(id: string, manager?: EntityManager): Promise<UpdateResult> {
    return this.getRepository(manager).update(
      { id, usedAt: IsNull() },
      { usedAt: () => 'CURRENT_TIMESTAMP' },
    );
  }
}
