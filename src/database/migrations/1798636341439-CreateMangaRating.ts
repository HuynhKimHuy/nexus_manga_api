import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMangaRating1798636341439 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "tbl_manga_ratings" (
        "manga_id" UUID NOT NULL REFERENCES "tbl_mangas"("id") ON DELETE CASCADE,
        "user_id" UUID NOT NULL REFERENCES "tbl_users"("id") ON DELETE CASCADE,
        "score" SMALLINT NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT "pk_manga_ratings" PRIMARY KEY ("manga_id", "user_id"),
        CONSTRAINT "chk_manga_ratings_score" CHECK ("score" BETWEEN 1 AND 5)
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_manga_ratings";`);
  }
}
