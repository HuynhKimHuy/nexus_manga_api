import { z } from 'zod';

export const pageResponseSchema = z.object({
  id: z.uuid(),
  pageNumber: z.number().int().positive(),
  url: z.url(),
  contentType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});

export const batchPagesResponseSchema = z.object({
  pages: z.array(pageResponseSchema),
});

export type PageResponse = z.infer<typeof pageResponseSchema>;
export type BatchPagesResponse = z.infer<typeof batchPagesResponseSchema>;
