ALTER TABLE "clutches"
  ADD COLUMN "source_event_id" UUID;

CREATE INDEX "clutches_source_event_id_idx"
  ON "clutches"("source_event_id");

ALTER TABLE "clutches"
  ADD CONSTRAINT "clutches_source_event_id_fkey"
  FOREIGN KEY ("source_event_id")
  REFERENCES "reproductive_events"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;
