import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import { Authorize } from '../../auth/decorators/authorization.decorator.js';
import type { AuthenticatedRequest } from '../../auth/types/authenticated-request.type.js';
import { MangaRatingService } from '../services/maga-rating.service.js';
import { rateMangaSchema, type RateMangaDto } from '../dto/rate-manga.dto.js';
import {
  ApiMangaRatingsControllerDocs,
  ApiRatingSummaryDocs,
  ApiMyRatingDocs,
  ApiRateMangaDocs,
} from '../docs/manga-ratings.swagger.js';

@Controller('mangas/:mangaId/ratings')
@ApiMangaRatingsControllerDocs()
export class MangaRatingsController {
  constructor(private readonly ratings: MangaRatingService) {}

  @Get()
  @ApiRatingSummaryDocs()
  getSummary(@Param('mangaId', ParseUUIDPipe) mangaId: string) {
    return this.ratings.getRatingSummary(mangaId.toLowerCase());
  }

  @Get('me')
  @Authorize('authenticated')
  @ApiMyRatingDocs()
  getMyRating(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ratings.myRating(
      mangaId.toLowerCase(),
      req.user!.sub.toLowerCase(),
    );
  }

  @Put('me')
  @Authorize('authenticated')
  @ApiRateMangaDocs()
  rateManga(
    @Param('mangaId', ParseUUIDPipe) mangaId: string,
    @Req() req: AuthenticatedRequest,
    @Body({ schema: rateMangaSchema }) dto: RateMangaDto,
  ) {
    return this.ratings.rateManga(
      mangaId.toLowerCase(),
      req.user!.sub.toLowerCase(),
      dto.score,
    );
  }
}
