import type {} from 'multer';
import { randomUUID } from 'node:crypto';
import { R2StorageService } from '../../storage/r2-storage-service.js';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { validateImage } from '../../chapters/utils/chapter-pages.upload.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { GenreRepository } from '../../genres/repositories/genre.repo.js';
import type { EntityManager } from 'typeorm';
import { QueryFailedError } from 'typeorm';
import { Mangas, MangaStatus } from '../entities/mangas.entity.js';
import { MangaRepo } from '../repositories/mangas.repo.js';
import { CreateMangaDto } from '../dto/create-manga.dto.js';

import type { UpdateMangaDto } from '../dto/update-manga.dto.js';
import type { ComicType } from '../types/comic-type.js';

@Injectable()
export class MangaService {
  private readonly logger = new Logger(MangaService.name);
  constructor(
    private readonly mangaRepo: MangaRepo,
    private readonly storage: R2StorageService,
    private readonly genres: GenreRepository,
  ) {}

  async findAll(): Promise<Mangas[]> {
    return this.mangaRepo.findAll();
  }

  async findById(id: string): Promise<Mangas> {
    const manga = await this.mangaRepo.findById(id);
    if (!manga) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: id,
      });
    }
    return manga;
  }

  async deleteById(id: string): Promise<void> {
    const keys = await this.mangaRepo.deleteTree(id);
    if (keys === null)
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: id,
      });
    // Only clean storage after a confirmed commit. Never delete a referenced object.
    for (const key of keys) {
      try {
        if (!(await this.mangaRepo.isPageReferenced(key)))
          await this.storage.deleteObject(key);
      } catch {
        this.logger.error(`Manga deleted; R2 page cleanup failed: ${key}`);
      }
    }
  }

  async createManga(
    dto: CreateMangaDto,
    legacyCover?: Express.Multer.File,
  ): Promise<Mangas> {
    if (legacyCover) {
      const cover = await this.uploadCoverFile(legacyCover);
      try {
        return await this.persistManga({ ...dto, coverImage: cover.url });
      } catch (error) {
        this.logger.error(`Manga save failed; retained R2 cover: ${cover.key}`);
        this.rethrowWriteError(error);
      }
    }
    try {
      return await this.persistManga(dto);
    } catch (error) {
      this.rethrowWriteError(error);
    }
  }

  async uploadCover(id: string, file: Express.Multer.File): Promise<Mangas> {
    await this.findById(id);
    const cover = await this.uploadCoverFile(file);

    try {
      await this.mangaRepo.updateById(id, { coverImage: cover.url });
      return this.findById(id);
    } catch (error) {
      this.logger.error(`Cover save failed; retained R2 cover: ${cover.key}`);
      throw error;
    }
  }

  async findPaginated(
    page: number,
    limit: number,
    status?: MangaStatus,
    search?: string,
    genre?: string,
    comicType?: ComicType,
  ): Promise<{
    data: Mangas[];
    meta: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }> {
    const { data, total } = await this.mangaRepo.findPaginated(
      page,
      limit,
      status,
      search,
      genre,
      comicType,
    );
    const totalPages = Math.ceil(total / limit);
    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  findFeatured(): Promise<Mangas[]> {
    return this.mangaRepo.findFeatured();
  }

  private async resolveGenres(ids: string[], manager: EntityManager) {
    const uniqueIds = [...new Set(ids.map((id) => id.toLowerCase()))];
    const genres = await this.genres.findByIds(uniqueIds, manager);
    if (genres.length !== uniqueIds.length) {
      throw new BusinessException(ErrorCode.GENRE_NOT_FOUND, {
        details: uniqueIds
          .filter((id) => !genres.some((genre) => genre.id === id))
          .map((id) => ({
            field: 'genreIds',
            message: `Genre not found: ${id}`,
          })),
      });
    }
    return genres;
  }

  private persistManga(dto: CreateMangaDto): Promise<Mangas> {
    const { genreIds } = dto;
    if (genreIds === undefined) return this.mangaRepo.create(dto);
    return this.mangaRepo.transaction(async (manager) => {
      const genres = await this.resolveGenres(genreIds, manager);
      return this.mangaRepo.create(dto, manager, genres);
    });
  }

  async updateById(id: string, data: UpdateMangaDto): Promise<Mangas> {
    const { genreIds } = data;
    if (genreIds !== undefined) {
      try {
        return await this.mangaRepo.transaction(async (manager) => {
          const manga = await this.mangaRepo.findForUpdate(id, manager);
          if (!manga)
            throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
              resourceId: id,
            });
          const genres = await this.resolveGenres(genreIds, manager);
          return this.mangaRepo.saveWithGenres(manga, data, genres, manager);
        });
      } catch (error) {
        this.rethrowWriteError(error, id);
      }
    }
    const manga = await this.mangaRepo.findById(id);
    if (!manga) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: id,
      });
    }
    const { genreIds: _genreIds, ...updateData } = data;
    if (updateData.slug === manga.slug) {
      delete updateData.slug;
    }
    if (Object.keys(updateData).length === 0) {
      return manga;
    }
    const result = await this.mangaRepo
      .updateById(id, updateData)
      .catch((error: unknown) => {
        this.rethrowWriteError(error, id);
      });
    if (result.affected === 0) {
      throw new BusinessException(ErrorCode.MANGA_NOT_FOUND, {
        resourceId: id,
      });
    }
    return this.findById(id);
  }

  private async uploadCoverFile(file: Express.Multer.File) {
    if (!file.buffer.length || file.buffer.length > 5 * 1024 * 1024)
      throw new BadRequestException('Cover must contain 1 byte to 5 MiB.');
    const contentType = validateImage(file);
    const extensions: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const extension = extensions[contentType];

    const key = `mangas/covers/${randomUUID()}.${extension}`;
    const url = await this.storage.uploadObject(key, file.buffer, contentType);
    return { key, url };
  }

  private rethrowWriteError(error: unknown, resourceId?: string): never {
    if (error instanceof QueryFailedError) {
      const driverError = error.driverError as {
        code?: string;
        constraint?: string;
      };
      // Match the slug constraint created by the existing migration, not other unique violations.
      if (
        driverError.code === '23505' &&
        driverError.constraint === 'tbl_mangas_slug_key'
      ) {
        throw new BusinessException(ErrorCode.MANGA_SLUG_ALREADY_EXISTS, {
          resourceId,
          cause: error,
        });
      }
    }
    throw error;
  }
}
