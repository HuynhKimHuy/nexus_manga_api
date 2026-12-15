import { ApiOkResponse } from '@nestjs/swagger';
import { z } from 'zod';
import { apiSuccessResponseSchema } from '../../common/response/api-response.js';
import { mangaResponseSchema } from './dto/manga-response.dto.js';
import { comicTypeResponseSchema } from './dto/comic-type-response.dto.js';
import { COMIC_TYPES, COMIC_TYPE_LABELS } from './types/comic-type.js';
import { Authorize } from '../auth/decorators/authorization.decorator.js';
import type {} from 'multer';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  Body,
  Delete,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UploadedFile,
  UseInterceptors,
  Controller,
  Get,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { MangaService } from './services/mangas.service.js';
import {
  createMangaSchema,
  type CreateMangaDto,
} from './dto/create-manga.dto.js';
import {
  paginationQuerySchema,
  type PaginationQueryDto,
} from './dto/pagination-query.dto.js';
import {
  updateMangaSchema,
  type UpdateMangaDto,
} from './dto/update-manga.dto.js';
import {
  ApiCreateMangaDocs,
  ApiDeleteMangaDocs,
  ApiGetMangaDocs,
  ApiListMangasDocs,
  ApiMangaControllerDocs,
  ApiUpdateMangaDocs,
  ApiUploadMangaCoverDocs,
} from './docs/manga.swagger.js';

const MAX_COVER_SIZE = 5 * 1024 * 1024;

@Controller('mangas')
@ApiMangaControllerDocs()
export class MangaController {
  constructor(private readonly mangaService: MangaService) {}

  @Get('comic-types')
  @ApiOkResponse({
    description:
      'Comic type values and Vietnamese display labels for filters and forms.',
    standardSchema: apiSuccessResponseSchema(z.array(comicTypeResponseSchema)),
  })
  findComicTypes() {
    return COMIC_TYPES.map((value) => ({
      value,
      label: COMIC_TYPE_LABELS[value],
    }));
  }

  //Find manga
  @Get(['', 'paginated'])
  @ApiListMangasDocs()
  findPaginated(
    @Query({ schema: paginationQuerySchema }) query: PaginationQueryDto,
  ) {
    return this.mangaService.findPaginated(
      query.page,
      query.limit,
      query.status,
      query.search,
      query.genre,
      query.comicType,
    );
  }
  @Get('featured')
  @ApiOkResponse({
    standardSchema: apiSuccessResponseSchema(z.array(mangaResponseSchema)),
  })
  findFeatured() {
    return this.mangaService.findFeatured();
  }

  //Find By ID
  @Get(':id')
  @ApiGetMangaDocs()
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.mangaService.findById(id);
  }

  @Delete(':id')
  @Authorize('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteMangaDocs()
  deleteById(@Param('id', ParseUUIDPipe) id: string) {
    return this.mangaService.deleteById(id);
  }

  // Create manga
  @Post()
  @Authorize('admin')
  @ApiCreateMangaDocs()
  create(@Body({ schema: createMangaSchema }) dto: CreateMangaDto) {
    return this.mangaService.createManga(dto);
  }

  // Upload manga cover
  @Post(':id/cover')
  @Authorize('admin')
  @UseInterceptors(
    FileInterceptor('coverImage', {
      limits: { fileSize: MAX_COVER_SIZE, files: 1, fields: 0 },
    }),
  )
  @ApiUploadMangaCoverDocs()
  uploadCover(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() coverImage?: Express.Multer.File,
  ) {
    if (!coverImage) {
      throw new BadRequestException('coverImage file is required.');
    }
    return this.mangaService.uploadCover(id, coverImage);
  }

  //upload manga
  @Patch(':id')
  @Authorize('admin')
  @ApiUpdateMangaDocs()
  updateById(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateMangaSchema }) dto: UpdateMangaDto,
  ) {
    return this.mangaService.updateById(id, dto);
  }
}
