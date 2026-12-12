import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTableGenres1796959879991 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE tbl_genres(
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(50) NOT NULL,
            slug VARCHAR(50) NOT NULL UNIQUE
            )
        `);

    await queryRunner.query(`
            CREATE TABLE tbl_manga_genres(
             manga_id UUID NOT NULL REFERENCES tbl_mangas(id) ON DELETE CASCADE,
             genre_id UUID NOT NULL REFERENCES tbl_genres(id) ON DELETE RESTRICT,
             PRIMARY KEY (manga_id, genre_id)
            )
        `);

    await queryRunner.query(`
        CREATE INDEX idx_manga_genres_genre_id ON tbl_manga_genres (genre_id)
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE tbl_manga_genres');
    await queryRunner.query('DROP TABLE tbl_genres');
  }
}
