ALTER TABLE "notification_preferences"
  ADD COLUMN "reminder_mode" VARCHAR(20) NOT NULL DEFAULT 'digest',
  ADD CONSTRAINT "notification_preferences_reminder_mode_check"
    CHECK ("reminder_mode" IN ('digest', 'individual'));

ALTER TABLE "notifications"
  ADD COLUMN "metadata" JSONB;

-- Historical in-app notifications are kept unchanged. Only pending external
-- deliveries are suppressed because the default delivery mode is now a digest.

UPDATE "push_delivery_attempts"
SET "status" = 'failed',
    "error_code" = 'daily_digest_enabled',
    "next_attempt_at" = NULL,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "status" IN ('queued', 'retry_scheduled')
  AND "notification_id" IN (
    SELECT "id" FROM "notifications"
    WHERE "category" = 'care'
      AND "target_path" LIKE '/tasks/%'
  );

UPDATE "email_delivery_attempts"
SET "status" = 'failed',
    "error_code" = 'daily_digest_enabled',
    "next_attempt_at" = NULL,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "status" IN ('queued', 'retry_scheduled')
  AND "notification_id" IN (
    SELECT "id" FROM "notifications"
    WHERE "category" = 'care'
      AND "target_path" LIKE '/tasks/%'
  );
