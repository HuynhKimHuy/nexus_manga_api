import { vietnamDateTimeSchema } from '../../../common/dto/vietnam-datetime.dto.js';
import { genreResponseSchema } from '../../genres/dto/genre-response.dto.js';
import { z } from 'zod';
import { createMangaSchema } from './create-manga.dto.js';

// JSON responses use nullable database columns and strings for bigint/numeric.
export const mangaResponseSchema = z.object({
  ...createMangaSchema.omit({ genreIds: true }).required().shape,
  genres: z.array(genreResponseSchema),
  id: z.uuid(),
  description: createMangaSchema.shape.description.unwrap().nullable(),
  coverImage: createMangaSchema.shape.coverImage.unwrap().nullable(),
  author: createMangaSchema.shape.author.unwrap().nullable(),
  artist: createMangaSchema.shape.artist.unwrap().nullable(),
  releaseYear: createMangaSchema.shape.releaseYear.unwrap().nullable(),
  views: z.string().meta({
    example: '0',
    description: 'PostgreSQL bigint serialized as a string.',
  }),
  rating: z.string().meta({
    example: '0.00',
    description: 'PostgreSQL numeric serialized as a string.',
  }),
  createdAt: vietnamDateTimeSchema,
  updatedAt: vietnamDateTimeSchema,
});

export const paginatedMangasResponseSchema = z.object({
  data: z.array(mangaResponseSchema),
  meta: z.object({
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(50),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  }),
});

export type MangaResponse = z.infer<typeof mangaResponseSchema>;
export type PaginatedMangasResponse = z.infer<
  typeof paginatedMangasResponseSchema
>;
