import { z } from 'zod';

// Multipart fields arrive as strings. File content and batch storage limits are
// checked separately after Multer has extracted the files.
export const uploadPagesSchema = z.strictObject({
  startPage: z
    .string()
    .regex(/^\d+$/)
    .default('1')
    .transform(Number)
    .pipe(z.number().int().positive()),
});

export type UploadPagesDto = z.infer<typeof uploadPagesSchema>;
