ALTER TABLE "notification_preferences"
  ADD COLUMN "email_enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "email_enabled_at" TIMESTAMPTZ(6);

CREATE TABLE "email_delivery_attempts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "notification_id" UUID,
  "delivery_key" VARCHAR(180) NOT NULL,
  "attempt_number" INTEGER NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
  "scheduled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempted_at" TIMESTAMPTZ(6),
  "sent_at" TIMESTAMPTZ(6),
  "next_attempt_at" TIMESTAMPTZ(6),
  "error_code" VARCHAR(80),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_delivery_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "email_delivery_attempts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "email_delivery_attempts_notification_id_fkey"
    FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "email_delivery_attempts_delivery_attempt_unique"
  ON "email_delivery_attempts"("delivery_key", "attempt_number");
CREATE INDEX "email_delivery_attempts_status_scheduled_idx"
  ON "email_delivery_attempts"("status", "scheduled_at");
CREATE INDEX "email_delivery_attempts_user_created_idx"
  ON "email_delivery_attempts"("user_id", "created_at" DESC);
CREATE INDEX "email_delivery_attempts_notification_idx"
  ON "email_delivery_attempts"("notification_id");
