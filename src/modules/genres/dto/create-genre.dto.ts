import { z } from 'zod';
export const createGenreSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().nullable().optional(),
});
export type CreateGenreDto = z.infer<typeof createGenreSchema>;
export const updateGenreSchema = createGenreSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required',
  })
  .meta({
    title: 'UpdateGenre',
    minProperties: 1,
    description:
      'Provide at least one field. Set description to null to clear it.',
  });
export type UpdateGenreDto = z.infer<typeof updateGenreSchema>;
