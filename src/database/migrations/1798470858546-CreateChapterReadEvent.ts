import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateChapterReadEvents1798460000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE tbl_chapter_read_events(
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            chapter_id UUID NOT NULL REFERENCES tbl_chapters(id) ON DELETE CASCADE,
            reader_key VARCHAR(64) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
            `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE tbl_chapter_read_events`);
  }
}
