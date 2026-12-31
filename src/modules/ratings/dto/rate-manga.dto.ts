import { z } from 'zod';

export const rateMangaSchema = z.strictObject({
    score: z.number().int().min(1).max(5),
});

export type RateMangaDto = z.infer<typeof rateMangaSchema>;