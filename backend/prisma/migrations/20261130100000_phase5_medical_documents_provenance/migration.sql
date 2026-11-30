ALTER TABLE "animals"
  ADD COLUMN "origin_scope" VARCHAR(12);

UPDATE "animals"
SET "origin_scope" = CASE
  WHEN "origin_type" = 'bred_in_house'
    OR "origin_clutch_id" IS NOT NULL
    OR "origin_offspring_batch_id" IS NOT NULL THEN 'internal'
  WHEN "origin_type" IN ('purchased', 'adopted', 'rescue', 'wild_caught', 'transferred') THEN 'external'
  ELSE NULL
END
WHERE "origin_scope" IS NULL;

ALTER TABLE "animals"
  ADD CONSTRAINT "animals_origin_scope_check"
  CHECK ("origin_scope" IS NULL OR "origin_scope" IN ('internal', 'external'));

ALTER TABLE "documents"
  ADD COLUMN "expires_at" DATE,
  ADD COLUMN "reminder_days" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "documents"
  ADD CONSTRAINT "documents_reminder_days_check"
  CHECK ("reminder_days" BETWEEN 0 AND 3650);

ALTER TABLE "tasks"
  ADD COLUMN "document_id" UUID;

ALTER TABLE "tasks"
  ADD CONSTRAINT "tasks_document_id_fkey"
  FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE;

CREATE UNIQUE INDEX "tasks_document_id_key"
  ON "tasks"("document_id");

CREATE INDEX "documents_user_expiry_idx"
  ON "documents"("user_id", "expires_at");
