import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { envFilePaths } from '../config/env.paths.js';
import { envSchema } from '../config/env.schema.js';
import { Genre } from '../modules/genres/entities/genre.entity.js';
import { Mangas } from '../modules/mangas/entities/mangas.entity.js';
import { Chapters } from '../modules/chapters/entities/chapters.entity.js';
import { User } from '../modules/users/entities/user.entity.js';
import { UserProfile } from '../modules/users/entities/user-profile.entity.js';
import { ChapterReadEventEntity } from '../modules/reads/entities/chaper-read-event.entity.js';
import { MangaRatingEntity } from '../modules/ratings/entities/manga-rating-entity.js';

for (const path of envFilePaths) {
  if (existsSync(path)) {
    loadEnvFile(path);
  }
}

const env = envSchema.parse(process.env);

export default new DataSource({
  type: 'postgres',

  host: env.POSTGRES_HOST,
  port: env.POSTGRES_PORT,
  username: env.POSTGRES_USER,
  password: env.POSTGRES_PASSWORD,
  database: env.POSTGRES_DB,

  entities: [
    Genre,
    Mangas,
    Chapters,
    User,
    UserProfile,
    ChapterReadEventEntity,
    MangaRatingEntity,
  ],
  synchronize: false,
  migrationsRun: false,

  migrations: [
    fileURLToPath(new URL('./migrations/*{.ts,.js}', import.meta.url)),
  ],
});
