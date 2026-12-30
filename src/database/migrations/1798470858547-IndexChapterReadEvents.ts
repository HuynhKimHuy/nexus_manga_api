import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexChapterReadEvents1798470858547 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX idx_chapter_read_events_reader_latest
      ON tbl_chapter_read_events (chapter_id, reader_key, created_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_chapter_read_events_reader_latest');
  }
}
