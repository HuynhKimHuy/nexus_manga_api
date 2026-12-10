import { z } from 'zod';
import { responseMetadataSchema } from '../../response/api-response.js';
import { ErrorCode } from './error-code.js';

export const apiErrorResponseSchema = responseMetadataSchema.extend({
  success: z.literal(false),
  data: z.null(),
  meta: z.null(),
  error: z.object({
    code: z.enum(ErrorCode),
    message: z.string(),
    details: z
      .array(z.object({ field: z.string(), message: z.string() }))
      .optional(),
  }),
});
