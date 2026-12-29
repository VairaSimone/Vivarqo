ALTER TABLE "notification_preferences"
  ADD COLUMN "reminder_mode" VARCHAR(20) NOT NULL DEFAULT 'digest',
  ADD CONSTRAINT "notification_preferences_reminder_mode_check"
    CHECK ("reminder_mode" IN ('digest', 'individual'));

ALTER TABLE "notifications"
  ADD COLUMN "metadata" JSONB;

-- Keep the historical records, but remove their unread badge and suppress
-- any one-task care reminder that has not yet been delivered.
UPDATE "notifications"
SET "read_at" = COALESCE("read_at", CURRENT_TIMESTAMP)
WHERE "category" = 'care'
  AND "target_path" LIKE '/tasks/%'
  AND "read_at" IS NULL;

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
