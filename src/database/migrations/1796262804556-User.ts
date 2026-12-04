import { MigrationInterface, QueryRunner } from 'typeorm';

export class User1796262804556 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "tbl_users" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "email" VARCHAR(255) NOT NULL UNIQUE,
        "password_hash" VARCHAR(255),
        "google_sub" VARCHAR(255) UNIQUE,
        "role" VARCHAR(20) NOT NULL DEFAULT 'USER',
        "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        "email_verified_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT "chk_users_email_not_empty" CHECK ("email" <> ''),
        CONSTRAINT "chk_users_email_normalized"
          CHECK ("email" = LOWER(BTRIM("email"))),
        CONSTRAINT "chk_users_role"
          CHECK ("role" IN ('USER', 'ADMIN')),
        CONSTRAINT "chk_users_status"
          CHECK ("status" IN ('ACTIVE', 'BANNED'))
      );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_users";`);
  }
}
