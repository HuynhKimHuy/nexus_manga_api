import { z } from 'zod';
import { accessTokenResponseSchema } from '../dto/access-token-response.dto.js';
import { apiSuccessResponseSchema } from '../../../common/response/api-response.js';
import { applyDecorators } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';
import { ApiCommonErrors } from '../../../common/swagger/api-errors.decorator.js';
import { loginResponseSchema } from '../dto/login-response.dto.js';

export function ApiAuthControllerDocs() {
  return applyDecorators(ApiTags('Auth'), ApiCommonErrors());
}

export function ApiLoginDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Log in with email and password' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(loginResponseSchema),
      headers: {
        'Set-Cookie': {
          description: 'Sets the HttpOnly refreshToken cookie.',
          schema: { type: 'string' },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description: 'Invalid credentials or account without a password',
      standardSchema: apiErrorResponseSchema,
    }),
    ApiForbiddenResponse({
      description: 'Account is banned',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiRefreshDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Rotate the refresh-token cookie and issue a new access token',
    }),
    ApiCookieAuth(),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(accessTokenResponseSchema),
      headers: {
        'Set-Cookie': {
          description: 'Replaces the HttpOnly refreshToken cookie.',
          schema: { type: 'string' },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description: 'Invalid, expired, revoked or reused refresh token',
      standardSchema: apiErrorResponseSchema,
    }),
    ApiForbiddenResponse({
      description: 'Account is banned',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiLogoutDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Log out all sessions for the authenticated user',
      description: 'Clears the refresh-token cookie after revocation.',
    }),
    ApiBearerAuth(),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(z.null()),
      headers: {
        'Set-Cookie': {
          description: 'Expires the HttpOnly refreshToken cookie.',
          schema: { type: 'string' },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description: 'Invalid access token or inactive session',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiRevokeRefreshTokenDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Revoke the session owning the refresh-token cookie',
      description:
        'Missing or unknown cookies succeed without changing any sessions. Clears the refresh-token cookie.',
    }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(z.null()),
      headers: {
        'Set-Cookie': {
          description: 'Expires the HttpOnly refreshToken cookie.',
          schema: { type: 'string' },
        },
      },
    }),
  );
}
