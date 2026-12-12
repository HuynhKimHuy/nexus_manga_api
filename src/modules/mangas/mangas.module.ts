import { GenresModule } from '../genres/genres.module.js';
import { R2Module } from '../storage/r2.module.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Mangas } from './entities/mangas.entity.js';
import { MangaService } from './services/mangas.service.js';
import { MangaRepo } from './repositories/mangas.repo.js';
import { MangaController } from './mangas.controller.js';

@Module({
  imports: [GenresModule, TypeOrmModule.forFeature([Mangas]), R2Module],
  controllers: [MangaController],
  providers: [MangaService, MangaRepo],
  exports: [TypeOrmModule, MangaRepo],
})
export class MangasModule {}
