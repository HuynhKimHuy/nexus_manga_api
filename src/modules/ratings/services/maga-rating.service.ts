import { Injectable } from "@nestjs/common";
import { MangaRatingRepo } from "../repositories/manga-ratings.repo.js";
import { MangaRepo } from "../../mangas/repositories/mangas.repo.js";
import { BusinessException } from "../../../common/exceptions/business.exception.js";
import { ErrorCode } from "../../../common/filter/errors/error-code.js";


@Injectable()
export class MangaRatingService {
    constructor(
        private readonly ratingsRepo: MangaRatingRepo,
        private readonly MangaRepo: MangaRepo
    ) { }

    async rateManga(mangaId: string,
        userId: string,
        score: number) {
        return this.MangaRepo.transaction(
            async (manager) => {
                const manga = await this.MangaRepo.findForUpdate(mangaId, manager)
                if (!manga) {
                    throw new BusinessException(ErrorCode.MANGA_NOT_FOUND);
                }

                await this.ratingsRepo.uperRating(
                    manager, mangaId, userId, score,
                );

                const summary = await this.ratingsRepo.getRatingSummary(manager, mangaId)
                await this.ratingsRepo.updateMangaRating(manager, mangaId, summary.averageScore)
                return {
                    averageScore: summary.averageScore,
                    ratingCount: summary.ratingCount,
                    myScore: score,
                };
            }
        )
    }
    async getRatingSummary(mangaId: string): Promise<{
        averageScore: number | null;
        ratingCount: number;
    }> {
        return this.MangaRepo.transaction(async (manager) => {
            const manga = await this.MangaRepo.findById(
                mangaId, manager,
            );

            if (!manga) {
                throw new BusinessException(ErrorCode.MANGA_NOT_FOUND);
            }

            return this.ratingsRepo.getRatingSummary(manager, mangaId);
        });
    }

    async myRating(
        mangaId: string,
        userId: string
    ): Promise<{ myScore: number | null }> {
        return this.MangaRepo.transaction(
            async (manager) => {
                const manga = await this.MangaRepo.findById(mangaId, manager)
                if (!manga) {
                    throw new BusinessException(ErrorCode.MANGA_NOT_FOUND)
                }

                const rating = await this.ratingsRepo.findMyRating(manager, mangaId, userId)
                return {
                    myScore: rating ? rating.score : null,
                };
            }
        )
    }
}
