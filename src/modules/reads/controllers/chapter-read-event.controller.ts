import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  SetMetadata,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AUTHORIZATION_POLICY } from '../../auth/decorators/authorization.decorator.js';
import type { AuthenticatedRequest } from '../../auth/types/authenticated-request.type.js';
import { ChapterReadEventService } from '../service/chapter-read-event.service.js';
import { chapterReadResponseSchema } from '../dto/chapter-read-response.dto.js';
import { apiErrorResponseSchema } from '../../../common/filter/errors/api-error.schema.js';

export const READER_COOKIE_NAME = 'mangaReader';
const readerCookieSchema = z.uuid();
const emptyBodySchema = z.strictObject({}).optional();

@ApiTags('Chapter reads')
@Controller('mangas/:mangaId/chapters/:chapterId/read')
export class ChapterReadEventController {
  constructor(private readonly reads: ChapterReadEventService) {}

  @Post()
  @HttpCode(200)
  @SetMetadata(AUTHORIZATION_POLICY, 'chapter-reader')
  @ApiOperation({
    summary: 'Record a chapter read',
    description:
      'Counts at most once per reader/chapter every 30 minutes. Requires a published chapter with ready pages belonging to the manga. Authentication is optional; an active bearer account is used when supplied. Anonymous readers use the HttpOnly mangaReader cookie, issued automatically. Send credentials with browser requests to retain this cookie. Send no body or an empty object.',
  })
  @ApiOkResponse({ standardSchema: chapterReadResponseSchema })
  @ApiBadRequestResponse({
    description: 'Invalid UUID or nonempty body',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid bearer token',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiForbiddenResponse({
    description: 'Account is banned',
    standardSchema: apiErrorResponseSchema,
  })
  @ApiNotFoundResponse({
    description: 'Chapter is unavailable in this manga',
    standardSchema: apiErrorResponseSchema,
  })
  async recordRead(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
    @Body({ schema: emptyBodySchema }) _body: Record<string, never> | undefined,
  ): Promise<{ counted: boolean }> {
    let guestId: string | undefined;
    let readerKey: string;
    if (req.user) {
      readerKey = `user:${req.user.sub.toLowerCase()}`;
    } else {
      const cookies = req.cookies as Record<string, unknown> | undefined;
      const parsed = readerCookieSchema.safeParse(
        cookies?.[READER_COOKIE_NAME],
      );
      guestId = parsed.success ? parsed.data.toLowerCase() : randomUUID();
      readerKey = `guest:${guestId}`;
    }

    const result = await this.reads.recordRead(
      chapterId.toLowerCase(),
      readerKey,
      mangaId.toLowerCase(),
    );
    if (guestId) {
      res.cookie(READER_COOKIE_NAME, guestId, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/api/v1/mangas',
        maxAge: 365 * 24 * 60 * 60 * 1000,
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    return result;
  }
}
