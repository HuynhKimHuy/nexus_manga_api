import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Genre } from './entities/genre.entity.js';
import { GenreRepository } from './repositories/genre.repo.js';
import { GenreService } from './service/genre.service.js';
import { GenresController } from './genres.controller.js';
@Module({
  imports: [TypeOrmModule.forFeature([Genre])],
  controllers: [GenresController],
  providers: [GenreRepository, GenreService],
  exports: [GenreRepository],
})
export class GenresModule {}
