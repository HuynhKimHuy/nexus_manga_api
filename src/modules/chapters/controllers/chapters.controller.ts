import { Authorize } from '../../auth/decorators/authorization.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import type {} from 'multer';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  MAX_CHAPTER_IMAGES,
  MAX_PAGE_BYTES,
} from '../utils/chapter-pages.upload.js';
import { BusinessException } from '../../../common/exceptions/business.exception.js';
import { ErrorCode } from '../../../common/filter/errors/error-code.js';
import { ChapterService } from '../services/chapter.service.js';
import {
  createChapterBodySchema,
  type CreateChapterBodyDto,
} from '../dto/create-chapter.dto.js';
import {
  chapterPaginationQuerySchema,
  type ChapterPaginationQueryDto,
} from '../dto/pagination-query.dto.js';
import {
  updateChapterBodySchema,
  type UpdateChapterBodyDto,
} from '../dto/update-chapter.dto.js';
import {
  ApiChapterControllerDocs,
  ApiCreateChapterDocs,
  ApiDeleteChapterDocs,
  ApiGetChapterDocs,
  ApiListChaptersDocs,
  ApiUpdateChapterDocs,
} from '../docs/chapter.swagger.js';

@Controller('mangas/:mangaId/chapters')
@ApiChapterControllerDocs()
export class ChapterController {
  constructor(private readonly chapterService: ChapterService) {}

  @Get()
  @ApiListChaptersDocs()
  findPaginated(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Query({ schema: chapterPaginationQuerySchema })
    query: ChapterPaginationQueryDto,
  ) {
    return this.chapterService.findPaginated(
      mangaId,
      query.page,
      query.limit,
      query.status,
    );
  }

  @Get(':id')
  @ApiGetChapterDocs()
  async findById(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const chapter = await this.chapterService.findById(id);
    if (chapter.mangaId.toLowerCase() !== mangaId.toLowerCase()) {
      throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
        resourceId: id,
      });
    }
    return chapter;
  }

  @Post()
  @Authorize('admin')
  @ApiCreateChapterDocs()
  @UseInterceptors(
    FilesInterceptor('images', MAX_CHAPTER_IMAGES, {
      limits: {
        fileSize: MAX_PAGE_BYTES,
        files: MAX_CHAPTER_IMAGES,
        fields: 3,
      },
    }),
  )
  create(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Body({ schema: createChapterBodySchema }) dto: CreateChapterBodyDto,
    @UploadedFiles() images: Express.Multer.File[],
  ) {
    return this.chapterService.createChapter({ ...dto, mangaId }, images ?? []);
  }

  @Patch(':id')
  @Authorize('admin')
  @ApiUpdateChapterDocs()
  async updateById(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateChapterBodySchema }) dto: UpdateChapterBodyDto,
  ) {
    await this.findById(mangaId, id);
    return this.chapterService.updateById(id, dto);
  }

  @Delete(':id')
  @Authorize('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiDeleteChapterDocs()
  async deleteById(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.findById(mangaId, id);
    await this.chapterService.deleteById(id);
  }
}
