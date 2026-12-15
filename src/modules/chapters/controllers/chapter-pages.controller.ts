import {
  Authorize,
  AUTHORIZATION_POLICY,
} from '../../auth/decorators/authorization.decorator.js';
import type { AuthenticatedRequest } from '../../auth/types/authenticated-request.type.js';
import type {} from 'multer';
import {
  Controller,
  Body,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Req,
  SetMetadata,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ChapterPagesService } from '../services/chapter-pages.service.js';
import { MAX_CBZ_BYTES } from '../utils/chapter-pages.cbz.js';
import { MAX_PAGE_BYTES } from '../utils/chapter-pages.upload.js';
import { MAX_CHAPTER_IMAGES } from '../utils/chapter-pages.upload.js';
import { boundedMemoryStorage } from '../../../common/multipart/bounded-memory.storage.js';
import {
  uploadPagesSchema,
  type UploadPagesDto,
} from '../dto/upload-pages.dto.js';
import {
  ApiChapterPagesControllerDocs,
  ApiImportChapterPagesDocs,
  ApiListChapterPagesDocs,
  ApiUploadChapterPageDocs,
  ApiUploadChapterPagesDocs,
} from '../docs/chapter.swagger.js';

@Controller('mangas/:mangaId/chapters/:chapterId/pages')
@ApiChapterPagesControllerDocs()
export class ChapterPagesController {
  constructor(private readonly pages: ChapterPagesService) {}

  @Post()
  @Authorize('admin')
  @ApiUploadChapterPagesDocs()
  @UseInterceptors(
    FilesInterceptor('images', MAX_CHAPTER_IMAGES, {
      storage: boundedMemoryStorage(),
      limits: {
        fileSize: MAX_PAGE_BYTES,
        files: MAX_CHAPTER_IMAGES,
        fields: 1,
      },
    }),
  )
  uploadBatch(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Body({ schema: uploadPagesSchema }) body: UploadPagesDto,
    @UploadedFiles() images: Express.Multer.File[],
  ) {
    return this.pages.uploadBatch(mangaId, chapterId, body.startPage, images);
  }

  @Post('import')
  @Authorize('admin')
  @ApiImportChapterPagesDocs()
  @UseInterceptors(
    FileInterceptor('archive', {
      limits: { fileSize: MAX_CBZ_BYTES, files: 1, fields: 1 },
    }),
  )
  importCbz(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Body({ schema: uploadPagesSchema }) body: UploadPagesDto,
    @UploadedFile() archive?: Express.Multer.File,
  ) {
    return this.pages.importCbz(mangaId, chapterId, body.startPage, archive);
  }

  @Post(':pageNumber')
  @Authorize('admin')
  @ApiUploadChapterPageDocs()
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_PAGE_BYTES, files: 1, fields: 0 },
    }),
  )
  upload(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Param('pageNumber', ParseIntPipe) pageNumber: number,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.pages.upload(mangaId, chapterId, pageNumber, image);
  }
  @Get()
  @SetMetadata(AUTHORIZATION_POLICY, 'chapter-reader')
  @ApiListChapterPagesDocs()
  list(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Req() request?: AuthenticatedRequest,
  ) {
    return this.pages.list(mangaId, chapterId, request?.canReadDrafts === true);
  }
}
