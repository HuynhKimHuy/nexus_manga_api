import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RefreshTokens1796828841651 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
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

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "tbl_refresh_tokens";`);
  }
}
