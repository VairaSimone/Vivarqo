-- Persist exact photo sizes so account storage quotas cover every private upload.
-- IF NOT EXISTS keeps this compatible with canonical-schema bootstraps that already
-- include the columns before Prisma applies the migration.
ALTER TABLE "animals"
  ADD COLUMN IF NOT EXISTS "photo_size_bytes" BIGINT;

ALTER TABLE "eggs"
  ADD COLUMN IF NOT EXISTS "photo_size_bytes" BIGINT;
