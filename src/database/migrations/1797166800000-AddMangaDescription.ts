import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMangaDescription1797166800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE tbl_mangas ADD COLUMN description TEXT',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE tbl_mangas DROP COLUMN description');
  }
}
