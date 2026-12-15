import { Injectable } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import type {
  CreateGenreDto,
  UpdateGenreDto,
} from '../dto/create-genre.dto.js';
import { GenreRepository } from '../repositories/genre.repo.js';

@Injectable()
export class GenreService {
  constructor(private readonly genres: GenreRepository) {}
  findAll() {
    return this.genres.findAll();
  }
  async create(dto: CreateGenreDto) {
    try {
      return await this.genres.create(dto);
    } catch (error) {
      this.rethrowWriteError(error);
    }
  }
  async update(id: string, dto: UpdateGenreDto) {
    try {
      const result = await this.genres.updateById(id, dto);
      if (!result.affected)
        throw new BusinessException(ErrorCode.GENRE_NOT_FOUND, {
          resourceId: id,
        });
      const genre = await this.genres.findById(id);
      if (!genre)
        throw new BusinessException(ErrorCode.GENRE_NOT_FOUND, {
          resourceId: id,
        });
      return genre;
    } catch (error) {
      this.rethrowWriteError(error);
    }
  }
  async delete(id: string): Promise<void> {
    const result = await this.genres.deleteById(id);
    if (!result.affected)
      throw new BusinessException(ErrorCode.GENRE_NOT_FOUND, {
        resourceId: id,
      });
  }
  private rethrowWriteError(error: unknown): never {
    if (error instanceof QueryFailedError) {
      const driver = error.driverError as {
        code?: string;
        constraint?: string;
      };
      if (
        driver.code === '23505' &&
        driver.constraint === 'tbl_genres_slug_key'
      )
        throw new BusinessException(ErrorCode.GENRE_SLUG_ALREADY_EXISTS, {
          cause: error,
        });
    }
    throw error;
  }
}
