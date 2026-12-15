import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Genre } from '../entities/genre.entity.js';
import { In, Repository, type EntityManager } from 'typeorm';
import type {
  UpdateGenreDto,
  CreateGenreDto,
} from '../dto/create-genre.dto.js';

@Injectable()
export class GenreRepository {
  constructor(
    @InjectRepository(Genre)
    private readonly genreRepo: Repository<Genre>,
  ) {}

  findAll(): Promise<Genre[]> {
    return this.genreRepo.find({ order: { name: 'ASC' } });
  }

  async create(dto: CreateGenreDto): Promise<Genre> {
    const genre = this.genreRepo.create(dto);
    return this.genreRepo.save(genre);
  }

  findById(id: string): Promise<Genre | null> {
    return this.genreRepo.findOneBy({ id });
  }
  updateById(id: string, dto: UpdateGenreDto) {
    return this.genreRepo.update(id, dto);
  }
  deleteById(id: string) {
    return this.genreRepo.delete(id);
  }
  async findByIds(ids: string[], manager?: EntityManager): Promise<Genre[]> {
    if (ids.length === 0) return [];

    return (manager?.getRepository(Genre) ?? this.genreRepo).find({
      where: { id: In(ids) },
    });
  }
}
