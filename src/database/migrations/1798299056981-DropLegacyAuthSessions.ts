import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DropLegacyAuthSessions1798299056981 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_refresh_tokens";`);
    await queryRunner.query(`DROP TABLE "tbl_user_sessions";`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restore the schema only; deleted session/token records require a backup.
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

    await queryRunner.query(`
      CREATE TABLE "tbl_refresh_tokens" (
        "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "session_id" UUID NOT NULL,
        "token_hash" VARCHAR(64) NOT NULL UNIQUE,
        "expires_at" TIMESTAMPTZ NOT NULL,
        "used_at" TIMESTAMPTZ,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),

        CONSTRAINT "fk_refresh_tokens_session"
          FOREIGN KEY ("session_id") REFERENCES "tbl_user_sessions"("id")
          ON DELETE CASCADE,
        CONSTRAINT "chk_refresh_tokens_expires_after_created"
          CHECK ("expires_at" > "created_at")
      );
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_refresh_tokens_session_id"
        ON "tbl_refresh_tokens" ("session_id");
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_refresh_tokens_unused_per_session"
        ON "tbl_refresh_tokens" ("session_id")
        WHERE "used_at" IS NULL;
    `);
  }
}
