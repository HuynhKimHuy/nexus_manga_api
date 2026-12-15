import type { MigrationInterface, QueryRunner } from 'typeorm';

// Extend the existing migration without rewriting its history or losing rows.
export class CompleteGenres1796959879992 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tbl_genres
      ALTER COLUMN name TYPE VARCHAR(100), ALTER COLUMN slug TYPE VARCHAR(100),
      ADD COLUMN description TEXT,
      ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
    await queryRunner.query(`ALTER TABLE tbl_manga_genres DROP CONSTRAINT tbl_manga_genres_genre_id_fkey,
      ADD CONSTRAINT tbl_manga_genres_genre_id_fkey FOREIGN KEY (genre_id) REFERENCES tbl_genres(id) ON DELETE CASCADE`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL refuses narrowing if newer values exceed 50 characters; no truncation.
    await queryRunner.query(`ALTER TABLE tbl_genres
      ALTER COLUMN name TYPE VARCHAR(50), ALTER COLUMN slug TYPE VARCHAR(50),
      DROP COLUMN description, DROP COLUMN created_at, DROP COLUMN updated_at`);
    await queryRunner.query(`ALTER TABLE tbl_manga_genres DROP CONSTRAINT tbl_manga_genres_genre_id_fkey,
      ADD CONSTRAINT tbl_manga_genres_genre_id_fkey FOREIGN KEY (genre_id) REFERENCES tbl_genres(id) ON DELETE RESTRICT`);
  }
}
