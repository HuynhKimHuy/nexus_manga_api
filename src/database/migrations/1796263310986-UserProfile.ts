import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserProfile1796263310986 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "tbl_user_profiles" (
        "user_id" UUID PRIMARY KEY,
        "display_name" VARCHAR(100) NOT NULL,
        "avatar_url" VARCHAR(500),
        "bio" TEXT,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT "fk_user_profiles_user"
          FOREIGN KEY ("user_id") REFERENCES "tbl_users"("id")
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_user_profiles";`);
  }
}
