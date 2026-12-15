import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  type QueryDeepPartialEntity,
  type UpdateResult,
  type EntityManager,
} from 'typeorm';
import { Mangas, MangaStatus } from '../entities/mangas.entity.js';
import type { Genre } from '../../genres/entities/genre.entity.js';
import type { UpdateMangaDto } from '../dto/update-manga.dto.js';
import { CreateMangaDto } from '../dto/create-manga.dto.js';
import type { ComicType } from '../types/comic-type.js';

@Injectable()
export class MangaRepo {
  constructor(
    @InjectRepository(Mangas)
    private readonly mangaRepo: Repository<Mangas>,
  ) {}

  async findAll(): Promise<Mangas[]> {
    return this.mangaRepo.find({ relations: { genres: true } });
  }

  async findById(id: string, manager?: EntityManager): Promise<Mangas | null> {
    return (manager?.getRepository(Mangas) ?? this.mangaRepo).findOne({
      where: { id },
      relations: { genres: true },
    });
  }

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.mangaRepo.manager.transaction(work);
  }

  async deleteTree(id: string): Promise<string[] | null> {
    return this.transaction(async (manager) => {
      if (!(await this.findForUpdate(id, manager))) return null;
      // Serialize page uploads/publishing against removal of their chapters.
      await manager.query(
        'SELECT id FROM tbl_chapters WHERE manga_id = $1 ORDER BY id FOR UPDATE',
        [id],
      );
      const pages: { objectKey: string }[] = await manager.query(
        'WITH removed AS (DELETE FROM tbl_chapter_pages p USING tbl_chapters c WHERE p.chapter_id = c.id AND c.manga_id = $1 RETURNING p.object_key) SELECT object_key AS "objectKey" FROM removed',
        [id],
      );
      await manager.query('DELETE FROM tbl_chapters WHERE manga_id = $1', [id]);
      await manager.delete(Mangas, id);
      return pages.map((page) => page.objectKey);
    });
  }

  async isPageReferenced(objectKey: string): Promise<boolean> {
    const rows: unknown[] = await this.mangaRepo.manager.query(
      'SELECT 1 FROM tbl_chapter_pages WHERE object_key = $1 LIMIT 1',
      [objectKey],
    );
    return rows.length > 0;
  }

  findForUpdate(id: string, manager: EntityManager): Promise<Mangas | null> {
    return manager
      .getRepository(Mangas)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  async create(
    dto: CreateMangaDto,
    manager?: EntityManager,
    genres: Genre[] = [],
  ): Promise<Mangas> {
    const { genreIds: _genreIds, ...data } = dto;
    const repository = manager?.getRepository(Mangas) ?? this.mangaRepo;
    return repository.save(repository.create({ ...data, genres }));
  }

  async saveWithGenres(
    manga: Mangas,
    data: UpdateMangaDto,
    genres: Genre[],
    manager: EntityManager,
  ): Promise<Mangas> {
    const { genreIds: _genreIds, ...fields } = data;
    const repository = manager.getRepository(Mangas);
    await repository.save(repository.merge(manga, fields, { genres }));
    return repository.findOneOrFail({
      where: { id: manga.id },
      relations: { genres: true },
    });
  }

  findFeatured(): Promise<Mangas[]> {
    return this.mangaRepo.find({
      where: { isFeatured: true },
      relations: { genres: true },
      order: { createdAt: 'DESC', id: 'ASC' },
      take: 10,
    });
  }

  async findPaginated(
    page: number,
    limit: number,
    status?: MangaStatus,
    search?: string,
    genre?: string,
    comicType?: ComicType,
  ): Promise<{ data: Mangas[]; total: number }> {
    const qb = this.mangaRepo
      .createQueryBuilder('manga')
      .leftJoinAndSelect('manga.genres', 'genres');
    if (status) {
      qb.where('manga.status = :status', {
        status,
      });
    }
    if (search) {
      qb.andWhere('manga.title ILIKE :search', {
        search: `%${search}%`,
      });
    }
    if (genre) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM tbl_manga_genres mg JOIN tbl_genres g ON g.id = mg.genre_id WHERE mg.manga_id = manga.id AND g.slug = :genre)`,
        { genre },
      );
    }
    if (comicType) {
      qb.andWhere('manga.comicType = :comicType', { comicType });
    }
    const [data, total] = await qb
      .orderBy('manga.createdAt', 'DESC')
      .addOrderBy('manga.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data, total };
  }

  async updateById(
    id: string,
    data: QueryDeepPartialEntity<Omit<Mangas, 'genres'>>,
  ): Promise<UpdateResult> {
    return this.mangaRepo.update(id, data);
  }
}
