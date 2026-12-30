import { z } from 'zod';
import { responseMetadataSchema } from '../../../common/response/api-response.js';

export const chapterReadResponseSchema = responseMetadataSchema.extend({
  success: z.literal(true),
  data: z.object({ counted: z.boolean() }),
  meta: z.null(),
  error: z.null(),
});
