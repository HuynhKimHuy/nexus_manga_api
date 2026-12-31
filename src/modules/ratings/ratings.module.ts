import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { NextFunction, Request, Response } from 'express';
import { MangasModule } from '../mangas/mangas.module.js';
import { MangaRatingEntity } from './entities/manga-rating-entity.js';
import { MangaRatingRepo } from './repositories/manga-ratings.repo.js';
import { MangaRatingService } from './services/maga-rating.service.js';
import { MangaRatingsController } from './controllers/manga-ratings.controller.js';

@Module({
  imports: [MangasModule, TypeOrmModule.forFeature([MangaRatingEntity])],
  controllers: [MangaRatingsController],
  providers: [MangaRatingService, MangaRatingRepo],
  exports: [MangaRatingService],
})
export class RatingsModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply((_req: Request, res: Response, next: NextFunction) => {
        // Run before guards so authentication/validation errors are also private.
        res.setHeader('Cache-Control', 'no-store');
        next();
      })
      .forRoutes(
        { path: 'mangas/:mangaId/ratings/me', method: RequestMethod.GET },
        { path: 'mangas/:mangaId/ratings/me', method: RequestMethod.PUT },
      );
  }
}
