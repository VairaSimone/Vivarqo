ALTER TABLE "privacy_requests"
  ADD COLUMN "assigned_to_user_id" UUID,
  ADD COLUMN "assigned_at" TIMESTAMPTZ(6),
  ADD CONSTRAINT "privacy_requests_assigned_to_user_id_fkey"
    FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "privacy_requests_assigned_status_idx"
  ON "privacy_requests"("assigned_to_user_id", "status");

CREATE TABLE "privacy_request_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "request_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "event_type" VARCHAR(24) NOT NULL,
  "previous_status" VARCHAR(32),
  "new_status" VARCHAR(32),
  "public_message" TEXT,
  "internal_note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "privacy_request_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "privacy_request_events_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "privacy_requests"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "privacy_request_events_actor_user_id_fkey"
    FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "privacy_request_events_type_valid"
    CHECK ("event_type" IN (
      'created', 'status_changed', 'assigned', 'unassigned',
      'public_response', 'internal_note'
    )),
  CONSTRAINT "privacy_request_events_previous_status_valid"
    CHECK ("previous_status" IS NULL OR "previous_status" IN (
      'received', 'in_review', 'waiting_for_information', 'completed', 'rejected'
    )),
  CONSTRAINT "privacy_request_events_new_status_valid"
    CHECK ("new_status" IS NULL OR "new_status" IN (
      'received', 'in_review', 'waiting_for_information', 'completed', 'rejected'
    ))
);

CREATE INDEX "privacy_request_events_request_created_idx"
  ON "privacy_request_events"("request_id", "created_at");

CREATE INDEX "privacy_request_events_actor_created_idx"
  ON "privacy_request_events"("actor_user_id", "created_at");
