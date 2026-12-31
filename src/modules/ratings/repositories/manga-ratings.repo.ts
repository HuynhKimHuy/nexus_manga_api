import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { MangaRatingEntity } from '../entities/manga-rating-entity.js';
import { Mangas } from '../../mangas/entities/mangas.entity.js';

@Injectable()
export class MangaRatingRepo {
    async uperRating(
        manager: EntityManager,
        mangaId: string,
        userId: string,
        score: number,
    ): Promise<void> {
        await manager
            .createQueryBuilder()
            .insert()
            .into(MangaRatingEntity)
            .values({ mangaId, userId, score })
            .orUpdate(['score'], ['manga_id', 'user_id'], {
                skipUpdateIfNoValuesChanged: true,
            })
            .execute();
    }
    async getRatingSummary(
        manager: EntityManager,
        mangaId: string,
    ): Promise<{ averageScore: number | null; ratingCount: number }> {
        const row = await manager
            .getRepository(MangaRatingEntity)
            .createQueryBuilder('rating')
            .select('ROUND(AVG(rating.score), 2)', 'averageScore')
            .addSelect('COUNT(*)', 'ratingCount')
            .where('rating.mangaId = :mangaId', { mangaId })
            .getRawOne<{ averageScore: string | null; ratingCount: string }>();

        return {
            averageScore: row?.averageScore != null ? Number(row.averageScore) : null,
            ratingCount: Number(row?.ratingCount ?? 0),
        };
    }

    async findMyRating(
        manager: EntityManager,
        mangaId: string,
        userId: string,
    ): Promise<MangaRatingEntity | null> {
        const mangaRating = await manager
            .getRepository(MangaRatingEntity)
            .createQueryBuilder('rating')
            .where('rating.userId = :userId', { userId })
            .andWhere('rating.mangaId = :mangaId', { mangaId })
            .getOne();
        return mangaRating;
    }

    async updateMangaRating(
        manager: EntityManager,
        mangaId: string,
        averageScore: number | null,
    ): Promise<void> {
        const result = await manager
            .createQueryBuilder()
            .update(Mangas)
            .set({
                rating: (averageScore ?? 0).toFixed(2),
                updatedAt: () => 'updated_at',
            })
            .where('id = :mangaId', { mangaId })
            .execute();
        if (result.affected !== 1) {
            throw new Error('Manga rating update failed')
        }
    }
}
