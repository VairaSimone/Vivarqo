CREATE TABLE "private_object_deletion_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "storage_key" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processing_started_at" TIMESTAMPTZ(6),
    "lease_token" UUID,
    "last_error_code" VARCHAR(80),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "private_object_deletion_jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "private_object_deletion_jobs_storage_key_key"
ON "private_object_deletion_jobs"("storage_key");

CREATE INDEX "private_object_deletion_jobs_status_next_attempt_idx"
ON "private_object_deletion_jobs"("status", "next_attempt_at");

CREATE INDEX "private_object_deletion_jobs_completed_idx"
ON "private_object_deletion_jobs"("completed_at")
WHERE "completed_at" IS NOT NULL;
