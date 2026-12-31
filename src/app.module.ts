import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { GenresModule } from './modules/genres/genres.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { envSchema } from './config/env.schema.js';
import { envFilePaths } from './config/env.paths.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpLogginMiddleWare } from './common/middleware/http-login.middleware.js';
import { Genre } from './modules/genres/entities/genre.entity.js';
import { Mangas } from './modules/mangas/entities/mangas.entity.js';
import { MangasModule } from './modules/mangas/mangas.module.js';
import { RequestContextMiddleware } from './common/middleware/RequestExeptionMiddleware.js';
import { APP_FILTER } from '@nestjs/core';
import { GobalExeptionfilter } from './common/filter/gobal.exeption.js';
import { Chapters } from './modules/chapters/entities/chapters.entity.js';
import { ChaptersModule } from './modules/chapters/chapters.module.js';
import { R2Module } from './modules/storage/r2.module.js';
import { User } from './modules/users/entities/user.entity.js';
import { UserProfile } from './modules/users/entities/user-profile.entity.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChapterReadEventEntity } from './modules/reads/entities/chaper-read-event.entity.js';
import { ReadsModule } from './modules/reads/reads.module.js';
import { MangaRatingEntity } from './modules/ratings/entities/manga-rating-entity.js';
import { RatingsModule } from './modules/ratings/ratings.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: envFilePaths,
      validationSchema: envSchema,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        applicationName: 'nexus-manga-api',
        type: 'postgres',
        host: config.getOrThrow<string>('POSTGRES_HOST'),
        port: config.getOrThrow<number>('POSTGRES_PORT'),
        username: config.getOrThrow<string>('POSTGRES_USER'),
        password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
        database: config.getOrThrow<string>('POSTGRES_DB'),
        synchronize: false,
        migrationsRun: false,
        entities: [
          Genre,
          Mangas,
          Chapters,
          User,
          UserProfile,
          ChapterReadEventEntity,
          MangaRatingEntity,
        ],
      }),
    }),
    GenresModule,
    MangasModule,
    ChaptersModule,
    R2Module,
    UsersModule,
    AuthModule,
    ReadsModule,
    RatingsModule,
  ],

  controllers: [AppController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: GobalExeptionfilter,
    },
    AppService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestContextMiddleware, HttpLogginMiddleWare)
      .forRoutes('*');
  }
}
