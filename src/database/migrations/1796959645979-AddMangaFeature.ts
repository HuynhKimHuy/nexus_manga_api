import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMangaFeature1796959645979 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `
            ALTER TABLE tbl_mangas
            ADD COLUMN is_featured BOOLEAN NOT NULL DEFAULT FALSE
            `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE tbl_mangas DROP COLUMN is_featured
            `);
  }
}
