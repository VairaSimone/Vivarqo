CREATE TABLE "privacy_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "request_type" VARCHAR(32) NOT NULL,
  "message" TEXT NOT NULL,
  "status" VARCHAR(32) NOT NULL DEFAULT 'received',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),
  CONSTRAINT "privacy_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "privacy_requests_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "privacy_requests_type_valid"
    CHECK ("request_type" IN (
      'access', 'rectification', 'erasure', 'restriction',
      'portability', 'objection', 'consent_withdrawal', 'other'
    )),
  CONSTRAINT "privacy_requests_status_valid"
    CHECK ("status" IN (
      'received', 'in_review', 'waiting_for_information', 'completed', 'rejected'
    ))
);

CREATE INDEX "privacy_requests_user_created_idx"
  ON "privacy_requests"("user_id", "created_at" DESC);
