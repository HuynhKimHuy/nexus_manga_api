import { z } from 'zod';
import { vietnamDateTimeSchema } from '../../../common/dto/vietnam-datetime.dto.js';
import { createGenreSchema } from './create-genre.dto.js';
export const genreResponseSchema = createGenreSchema.extend({
  id: z.uuid(),
  description: z.string().nullable(),
  createdAt: vietnamDateTimeSchema,
  updatedAt: vietnamDateTimeSchema,
});
