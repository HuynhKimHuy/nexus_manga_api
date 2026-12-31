import { applyDecorators, SetMetadata } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';

export const AUTHORIZATION_POLICY = 'authorization-policy';
export type AuthorizationPolicy =
  'admin' | 'profile-owner' | 'account-reader' | 'chapter-reader' | 'authenticated';

export function Authorize(policy: AuthorizationPolicy) {
  return applyDecorators(
    SetMetadata(AUTHORIZATION_POLICY, policy),
    ApiBearerAuth(),
    ApiUnauthorizedResponse({
      description: 'UNAUTHORIZED',
      standardSchema: apiErrorResponseSchema,
    }),
    ApiForbiddenResponse({
      description: 'FORBIDDEN',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}
