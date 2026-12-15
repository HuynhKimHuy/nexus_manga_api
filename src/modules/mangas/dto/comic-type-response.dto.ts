import { z } from 'zod';
import { COMIC_TYPES } from '../types/comic-type.js';

export const comicTypeResponseSchema = z.object({
  value: z.enum(COMIC_TYPES),
  label: z.string(),
});
