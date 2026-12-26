import { z } from 'zod';
import { accessTokenResponseSchema } from '../dto/access-token-response.dto.js';
import { apiSuccessResponseSchema } from '../../../common/response/api-response.js';
import { applyDecorators } from '@nestjs/common';
import {
  ApiForbiddenResponse,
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
      summary: 'Issue a new access token using the refresh-token cookie',
    }),
    ApiCookieAuth(),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(accessTokenResponseSchema),
      headers: {
        'Set-Cookie': {
          description:
            'Keeps the same HttpOnly refreshToken cookie and expiry.',
          schema: { type: 'string' },
        },
      },
    }),
    ApiUnauthorizedResponse({
      description: 'Missing, invalid, expired or wrong-type refresh token',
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
      summary: 'Clear the refresh-token cookie',
      description:
        'Clears the browser refresh-token cookie without requiring an access token or revoking issued JWTs. Copies remain valid until their original expiry.',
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

export function ApiRevokeRefreshTokenDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'Clear the refresh-token cookie',
      description:
        'Clears the browser refresh-token cookie without requiring valid credentials. Issued JWTs remain valid until their original expiry.',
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
