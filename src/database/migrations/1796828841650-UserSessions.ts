import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UserSessions1796828841650 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "tbl_user_sessions" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "expires_at" TIMESTAMPTZ NOT NULL,
        "revoked_at" TIMESTAMPTZ,
        "last_used_at" TIMESTAMPTZ DEFAULT NOW(),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT "fk_user_sessions_user"
          FOREIGN KEY ("user_id") REFERENCES "tbl_users"("id")
          ON DELETE CASCADE,
        CONSTRAINT "chk_user_sessions_expires_after_created"
          CHECK ("expires_at" > "created_at")
      );
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_user_sessions_user_id"
        ON "tbl_user_sessions" ("user_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_user_sessions";`);
  }
}
