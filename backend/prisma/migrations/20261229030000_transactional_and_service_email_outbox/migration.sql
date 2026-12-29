ALTER TABLE "notification_preferences"
  ADD COLUMN "service_email_enabled" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "email_delivery_attempts"
  ADD COLUMN "recipient_email" CITEXT,
  ADD COLUMN "encrypted_message" TEXT,
  ADD COLUMN "requires_opt_in" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "preference_category" VARCHAR(40),
  ADD COLUMN "email_kind" VARCHAR(40);

ALTER TABLE "subscriptions"
  ADD COLUMN "premium_access_lost_at" TIMESTAMPTZ(6);

CREATE INDEX "email_delivery_attempts_user_status_created_idx"
  ON "email_delivery_attempts"("user_id", "status", "created_at" DESC);
