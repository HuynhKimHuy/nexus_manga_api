import { traceUploadStage } from '../../../common/diagnostics/upload-stage.js';
import {
  Authorize,
  AUTHORIZATION_POLICY,
} from '../../auth/decorators/authorization.decorator.js';
import type { AuthenticatedRequest } from '../../auth/types/authenticated-request.type.js';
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
  Req,
  SetMetadata,
  UploadedFiles,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type {} from 'multer';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation } from '@nestjs/swagger';
import { MAX_CBZ_BYTES, readCbz } from '../utils/chapter-pages.cbz.js';
import { boundedMemoryStorage } from '../../../common/multipart/bounded-memory.storage.js';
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
  @SetMetadata(AUTHORIZATION_POLICY, 'chapter-reader')
  @ApiListChaptersDocs()
  findPaginated(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Query({ schema: chapterPaginationQuerySchema })
    query: ChapterPaginationQueryDto,
    @Req() request?: AuthenticatedRequest,
  ) {
    return this.chapterService.findPaginated(
      mangaId,
      query.page,
      query.limit,
      query.status,
      request?.canReadDrafts === true,
    );
  }

  @Get(':id')
  @SetMetadata(AUTHORIZATION_POLICY, 'chapter-reader')
  @ApiGetChapterDocs()
  async findById(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    const chapter = await this.chapterInManga(mangaId, id);
    if (chapter.status !== 'published' && !request?.canReadDrafts)
      throw new BusinessException(ErrorCode.CHAPTER_NOT_FOUND, {
        resourceId: id,
      });
    return chapter;
  }

  private async chapterInManga(mangaId: string, id: string) {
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
      storage: boundedMemoryStorage(),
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

  @Post('import')
  @Authorize('admin')
  @ApiOperation({ summary: 'Create and publish a chapter from a CBZ archive' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['number', 'archive'],
      properties: {
        number: { type: 'string', example: '1.5' },
        title: { type: 'string', maxLength: 255 },
        archive: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('archive', {
      limits: { fileSize: MAX_CBZ_BYTES, files: 1, fields: 3 },
    }),
  )
  async importChapter(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Body({ schema: createChapterBodySchema }) dto: CreateChapterBodyDto,
    @UploadedFile() archive?: Express.Multer.File,
  ) {
    const images = await traceUploadStage(
      `mangaId=${mangaId}`,
      'cbz-extract',
      () => readCbz(archive),
    );
    return this.chapterService.createChapter({ ...dto, mangaId }, images);
  }

  @Patch(':id')
  @Authorize('admin')
  @ApiUpdateChapterDocs()
  async updateById(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateChapterBodySchema }) dto: UpdateChapterBodyDto,
  ) {
    await this.chapterInManga(mangaId, id);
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
    await this.chapterInManga(mangaId, id);
    await this.chapterService.deleteById(id);
  }
}
