ALTER TABLE "users"
ADD COLUMN "is_platform_admin" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "users_platform_admin_status_idx"
ON "users" ("is_platform_admin", "account_status")
WHERE "deleted_at" IS NULL;
