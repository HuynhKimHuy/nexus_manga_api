import { apiPaginatedResponseSchema } from '../../../common/response/api-response.js';
import { apiSuccessResponseSchema } from '../../../common/response/api-response.js';
import { applyDecorators } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiCommonErrors } from '../../../common/swagger/api-errors.decorator.js';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';
import { userResponseSchema } from '../dto/user-response.dto.js';
import { userProfileResponseSchema } from '../dto/user-profile-response.dto.js';

export function ApiUserControllerDocs() {
  return applyDecorators(ApiTags('Users'), ApiCommonErrors());
}

export function ApiRegisterUserDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Register a user' }),
    ApiCreatedResponse({
      standardSchema: apiSuccessResponseSchema(userResponseSchema),
    }),
    ApiConflictResponse({
      description: 'USER_EMAIL_ALREADY_EXISTS',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiListUsersDocs() {
  return applyDecorators(
    ApiOperation({
      summary: 'List registered accounts, newest first (admin only)',
    }),
    ApiOkResponse({
      standardSchema: apiPaginatedResponseSchema(userResponseSchema.array()),
    }),
  );
}

export function ApiGetUserDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Get a user' }),
    ApiParam({ name: 'id', format: 'uuid' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(userResponseSchema),
    }),
    ApiNotFoundResponse({
      description: 'USER_NOT_FOUND',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiGetUserProfileDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Get a user profile' }),
    ApiParam({ name: 'id', format: 'uuid' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(userProfileResponseSchema),
    }),
    ApiNotFoundResponse({
      description: 'USER_PROFILE_NOT_FOUND',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}

export function ApiUpdateUserProfileDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Complete or update a user profile' }),
    ApiParam({ name: 'id', format: 'uuid' }),
    ApiOkResponse({
      standardSchema: apiSuccessResponseSchema(userProfileResponseSchema),
    }),
    ApiNotFoundResponse({
      description: 'USER_NOT_FOUND',
      standardSchema: apiErrorResponseSchema,
    }),
  );
}
