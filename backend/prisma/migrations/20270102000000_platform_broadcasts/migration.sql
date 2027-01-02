CREATE TABLE "platform_broadcasts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_by_user_id" UUID,
    "channel" VARCHAR(10) NOT NULL,
    "title_it" VARCHAR(160) NOT NULL,
    "body_it" TEXT NOT NULL,
    "title_en" VARCHAR(160) NOT NULL,
    "body_en" TEXT NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
    "cursor_user_id" UUID,
    "matched_users" INTEGER NOT NULL DEFAULT 0,
    "processed_users" INTEGER NOT NULL DEFAULT 0,
    "email_queued" INTEGER NOT NULL DEFAULT 0,
    "push_queued" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(80),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_broadcasts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_broadcasts_channel_check" CHECK ("channel" IN ('email', 'push', 'both')),
    CONSTRAINT "platform_broadcasts_status_check" CHECK ("status" IN ('queued', 'processing', 'completed', 'failed')),
    CONSTRAINT "platform_broadcasts_created_by_user_id_fkey"
      FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "platform_broadcasts_status_created_idx"
    ON "platform_broadcasts" ("status", "created_at");

CREATE INDEX "platform_broadcasts_created_by_created_idx"
    ON "platform_broadcasts" ("created_by_user_id", "created_at" DESC);
