import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddComicType1797166900000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE tbl_mangas
      ADD COLUMN comic_type VARCHAR(30) NOT NULL DEFAULT 'unknown',
      ADD CONSTRAINT chk_mangas_comic_type CHECK
        (comic_type IN ('manga', 'manhwa', 'manhua', 'comic', 'vietnamese', 'other', 'unknown'))
    `);
    await queryRunner.query(
      'CREATE INDEX idx_mangas_comic_type ON tbl_mangas (comic_type)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_mangas_comic_type');
    await queryRunner.query(
      'ALTER TABLE tbl_mangas DROP CONSTRAINT chk_mangas_comic_type, DROP COLUMN comic_type',
    );
  }
}
