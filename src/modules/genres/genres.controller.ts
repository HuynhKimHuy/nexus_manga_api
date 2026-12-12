import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
  ApiNoContentResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiParam,
} from '@nestjs/swagger';
import { z } from 'zod';
import { Authorize } from '../auth/decorators/authorization.decorator.js';
import { apiSuccessResponseSchema } from '../../common/response/api-response.js';
import { ApiCommonErrors } from '../../common/swagger/api-errors.decorator.js';
import { apiErrorResponseSchema } from '../../common/filter/errors/api-error.schema.js';
import {
  createGenreSchema,
  updateGenreSchema,
  type CreateGenreDto,
  type UpdateGenreDto,
} from './dto/create-genre.dto.js';
import { genreResponseSchema } from './dto/genre-response.dto.js';
import { GenreService } from './service/genre.service.js';

@Controller('genres')
@ApiTags('Genres')
@ApiCommonErrors()
export class GenresController {
  constructor(private readonly genres: GenreService) {}
  @Get()
  @ApiOkResponse({
    standardSchema: apiSuccessResponseSchema(z.array(genreResponseSchema)),
  })
  findAll() {
    return this.genres.findAll();
  }
  @Post()
  @Authorize('admin')
  @ApiConflictResponse({
    description: 'GENRE_SLUG_ALREADY_EXISTS',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiCreatedResponse({
    standardSchema: apiSuccessResponseSchema(genreResponseSchema),
  })
  create(@Body({ schema: createGenreSchema }) dto: CreateGenreDto) {
    return this.genres.create(dto);
  }
  @Patch(':id')
  @Authorize('admin')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Genre UUID' })
  @ApiNotFoundResponse({
    description: 'GENRE_NOT_FOUND',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiConflictResponse({
    description: 'GENRE_SLUG_ALREADY_EXISTS',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiOkResponse({
    standardSchema: apiSuccessResponseSchema(genreResponseSchema),
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateGenreSchema }) dto: UpdateGenreDto,
  ) {
    return this.genres.update(id, dto);
  }
  @Delete(':id')
  @Authorize('admin')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Genre UUID' })
  @ApiNotFoundResponse({
    description: 'GENRE_NOT_FOUND',
    standardSchema: apiErrorResponseSchema,
  })
  @HttpCode(204)
  @ApiNoContentResponse()
  delete(@Param('id', ParseUUIDPipe) id: string) {
    return this.genres.delete(id);
  }
}
