import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ChapterReadEventEntity } from '../entities/chaper-read-event.entity.js';
import { Mangas } from '../../mangas/entities/mangas.entity.js';
import { Chapters } from '../../chapters/entities/chapters.entity.js';

@Injectable()
export class ChapterReadEventRepo {
  async getCurrentTime(manager: EntityManager): Promise<Date> {
    // Transaction NOW() may predate a wait on the reader/chapter lock.
    const [row]: { now: Date }[] = await manager.query(
      'SELECT clock_timestamp() AS now',
    );
    return row.now;
  }
  findLatestRead(
    manager: EntityManager,
    chapterId: string,
    readerKey: string,
  ): Promise<ChapterReadEventEntity | null> {
    const repo = manager.getRepository(ChapterReadEventEntity);

    return repo.findOne({
      where: { chapterId, readerKey },
      order: { createdAt: 'DESC' },
    });
  }
  //Create Envent on tlb_readEvent
  async createReadEvent(
    manager: EntityManager,
    chapterId: string,
    readerKey: string,
    createdAt: Date,
  ): Promise<void> {
    const repo = manager.getRepository(ChapterReadEventEntity);

    await repo.insert({ chapterId, readerKey, createdAt });
  }
  //Increment views on tbl_mangas
  async incrementMangaViews(
    manager: EntityManager,
    mangaId: string,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(Mangas)
      .set({
        views: () => 'views + 1',
        updatedAt: () => 'updated_at',
      })
      .where('id = :mangaId', { mangaId })
      .execute();
  }

  findReadableChapter(
    manager: EntityManager,
    chapterId: string,
  ): Promise<Chapters | null> {
    return manager
      .getRepository(Chapters)
      .createQueryBuilder('chapter')
      .where('chapter.id = :chapterId', { chapterId })
      .andWhere('chapter.status = :status', { status: 'published' })
      .andWhere(
        `EXISTS (
      SELECT 1 FROM tbl_chapter_pages AS page
      WHERE page.chapter_id = chapter.id AND page.upload_status = 'ready'
    )`,
      )
      .getOne();
  }
  //
  async lockReadPair(
    manager: EntityManager,
    chapterId: string,
    readerKey: string,
  ): Promise<void> {
    await manager.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))',
      [`${chapterId}:${readerKey}`],
    );
  }
}
