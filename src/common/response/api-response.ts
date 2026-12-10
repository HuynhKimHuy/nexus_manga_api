import { vietnamDateTimeSchema } from '../dto/vietnam-datetime.dto.js';
import { z } from 'zod';

export const responseMetadataSchema = z.object({
  statusCode: z.number().int(),
  message: z.string(),
  requestId: z.uuid(),
  timestamp: vietnamDateTimeSchema,
  path: z.string(),
});

export const paginationMetaSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

export type PaginationMeta = z.infer<typeof paginationMetaSchema>;

export interface ApiSuccessResponse<T> {
  success: true;
  statusCode: number;
  message: string;
  data: T;
  meta: PaginationMeta | null;
  error: null;
  requestId: string;
  timestamp: string;
  path: string;
}

export function apiSuccessResponseSchema<T extends z.ZodType>(data: T) {
  return responseMetadataSchema.extend({
    success: z.literal(true),
    data,
    meta: z.null(),
    error: z.null(),
  });
}

export function apiPaginatedResponseSchema<T extends z.ZodType>(data: T) {
  return apiSuccessResponseSchema(data).extend({ meta: paginationMetaSchema });
}

export function isPaginatedResult(
  value: unknown,
): value is { data: unknown[]; meta: PaginationMeta } {
  if (typeof value !== 'object' || value === null) return false;
  if (!('data' in value) || !Array.isArray(value.data) || !('meta' in value)) {
    return false;
  }
  return (
    Object.keys(value).length === 2 &&
    paginationMetaSchema.safeParse(value.meta).success
  );
}
